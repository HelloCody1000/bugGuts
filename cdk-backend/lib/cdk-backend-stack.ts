import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3n from 'aws-cdk-lib/aws-s3-notifications';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as path from 'path';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';

export class CdkBackendStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // ========================================================================
    // 1. STORAGE & DATABASES
    // ========================================================================
    const rawReportsBucket = new s3.Bucket(this, 'MaternalGutReportsBucket', {
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      // Retain ensures the bucket stays even if the stack is deleted, 
      // though rollbacks might still affect it if not fully committed.
      removalPolicy: cdk.RemovalPolicy.RETAIN, 
      cors: [{
        allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.POST, s3.HttpMethods.GET],
        allowedOrigins: ['*'], 
        allowedHeaders: ['*'],
      }],
    });

    const consultationTable = new dynamodb.Table(this, 'ConsultationTable', {
      partitionKey: { name: 'clientId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'reportId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const feedbackTable = new dynamodb.Table(this, 'FeedbackTable', {
      partitionKey: { name: 'feedbackId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // ========================================================================
    // 2. THE EVENT BUS (The central router)
    // ========================================================================
    const eventBus = new events.EventBus(this, 'GutHealthEventBus', {
      eventBusName: 'GutHealthSystemBus'
    });

    // ========================================================================
    // 3. THE MICROSERVICES (Lambda Functions)
    // ========================================================================
    const lambdaProps = {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'handler',
      bundling: { minify: true, sourceMap: true },
      environment: { EVENT_BUS_NAME: eventBus.eventBusName }
    };

    const extractorLambda = new nodejs.NodejsFunction(this, 'ExtractorLambda', {
      ...lambdaProps,
      entry: path.join(__dirname, 'lambdas/extractor/index.ts'),
      timeout: cdk.Duration.seconds(30),
    });

    const analyzerLambda = new nodejs.NodejsFunction(this, 'AnalyzerLambda', {
      ...lambdaProps,
      entry: path.join(__dirname, 'lambdas/analyzer/index.ts'),
      timeout: cdk.Duration.seconds(60),
    });

    const writerLambda = new nodejs.NodejsFunction(this, 'WriterLambda', {
      ...lambdaProps,
      entry: path.join(__dirname, 'lambdas/writer/index.ts'),
      environment: { 
        ...lambdaProps.environment,
        TABLE_NAME: consultationTable.tableName 
      }
    });

    const feedbackLambda = new nodejs.NodejsFunction(this, 'FeedbackLambda', {
      ...lambdaProps,
      entry: path.join(__dirname, 'lambdas/feedback/index.ts'),
      environment: { 
        ...lambdaProps.environment,
        FEEDBACK_TABLE_NAME: feedbackTable.tableName 
      }
    });

    const uploadLambda = new nodejs.NodejsFunction(this, 'UploadLambda', {
      ...lambdaProps,
      entry: path.join(__dirname, 'lambdas/upload/index.ts'),
      environment: { 
        ...lambdaProps.environment,
        BUCKET_NAME: rawReportsBucket.bucketName 
      }
    });

    // ========================================================================
    // 4. API GATEWAY
    // ========================================================================
    const api = new apigateway.RestApi(this, 'GutHealthApi', {
      restApiName: 'Gut Health Consultancy API',
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: ['Content-Type', 'Authorization'],
      },
    });

    const uploadResource = api.root.addResource('upload');
    uploadResource.addMethod('GET', new apigateway.LambdaIntegration(uploadLambda));

    const feedbackResource = api.root.addResource('feedback');
    feedbackResource.addMethod('POST', new apigateway.LambdaIntegration(feedbackLambda));

    // ========================================================================
    // 5. TRIGGERS & PERMISSIONS
    // ========================================================================

    // A. Extractor Permissions & Trigger
    rawReportsBucket.grantRead(extractorLambda);
    eventBus.grantPutEventsTo(extractorLambda);
    extractorLambda.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: [
        'textract:AnalyzeDocument',
        'textract:DetectDocumentText',
        'textract:GetDocumentAnalysis',
        'textract:GetDocumentTextDetection',
        'textract:StartDocumentAnalysis',
        'textract:StartDocumentTextDetection'
      ],
      resources: ['*'],
    }));

    // FIXED: Only ONE notification configuration per event type
    rawReportsBucket.addEventNotification(
      s3.EventType.OBJECT_CREATED, 
      new s3n.LambdaDestination(extractorLambda)
    );

    // B. Analyzer Permissions & Trigger
    eventBus.grantPutEventsTo(analyzerLambda);
// Replace your current analyzerLambda.addToRolePolicy block with this:
    analyzerLambda.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['bedrock:InvokeModel'],
      resources: [
        'arn:aws:bedrock:*::foundation-model/*',
        // The exact ARN pulled directly from your error log
        'arn:aws:bedrock:us-east-1:628677376833:inference-profile/us.anthropic.claude-sonnet-4-6'
      ],
    }));
    new events.Rule(this, 'TextExtractedRule', {
      eventBus,
      eventPattern: { source: ['guthealth.system'], detailType: ['TextExtracted'] },
      targets: [new targets.LambdaFunction(analyzerLambda)],
    });

    // C. Writer Permissions & Trigger
    consultationTable.grantWriteData(writerLambda);
    new events.Rule(this, 'AnalysisCompleteRule', {
      eventBus,
      eventPattern: { source: ['guthealth.system'], detailType: ['AnalysisComplete'] },
      targets: [new targets.LambdaFunction(writerLambda)],
    });

    // D. Additional Resource Grants
    rawReportsBucket.grantPut(uploadLambda);
    feedbackTable.grantWriteData(feedbackLambda);

    // ========================================================================
    // 6. OUTPUTS
    // ========================================================================
    new cdk.CfnOutput(this, 'ApiEndpoint', { value: api.url });
    new cdk.CfnOutput(this, 'ReportsBucketName', { value: rawReportsBucket.bucketName });
    new cdk.CfnOutput(this, 'ConsultationTableName', { value: consultationTable.tableName });
  }
}