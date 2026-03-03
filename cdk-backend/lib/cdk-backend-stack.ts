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
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      cors: [{
        allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.POST, s3.HttpMethods.GET],
        allowedOrigins: ['*'], // Restrict to localhost/domain later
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
      runtime: lambda.Runtime.NODEJS_20_X, // AWS CDK currently defaults NodejsFunction to 20.x, which is still highly stable for this
      handler: 'handler',
      bundling: { minify: true, sourceMap: true },
      environment: { EVENT_BUS_NAME: eventBus.eventBusName }
    };

    // A. The Extractor
    const extractorLambda = new nodejs.NodejsFunction(this, 'ExtractorLambda', {
      ...lambdaProps,
      entry: path.join(__dirname, 'lambdas/extractor/index.ts'),
      timeout: cdk.Duration.seconds(30),
    });

    // B. The Analyzer (The AI Brain)
    const analyzerLambda = new nodejs.NodejsFunction(this, 'AnalyzerLambda', {
      ...lambdaProps,
      entry: path.join(__dirname, 'lambdas/analyzer/index.ts'),
      timeout: cdk.Duration.seconds(60), // LLMs take time
    });

    // C. The Writer
    const writerLambda = new nodejs.NodejsFunction(this, 'WriterLambda', {
      ...lambdaProps,
      entry: path.join(__dirname, 'lambdas/writer/index.ts'),
      environment: { TABLE_NAME: consultationTable.tableName }
    });

    // D. The Feedback Handler
    const feedbackLambda = new nodejs.NodejsFunction(this, 'FeedbackLambda', {
      ...lambdaProps,
      entry: path.join(__dirname, 'lambdas/feedback/index.ts'),
      environment: { FEEDBACK_TABLE_NAME: feedbackTable.tableName }
    });

    // ========================================================================
    // 4. TRIGGERS & PERMISSIONS (The "IAM & Routing" layer)
    // ========================================================================
    
    // Extractor Permissions & Triggers
    rawReportsBucket.grantRead(extractorLambda);
    eventBus.grantPutEventsTo(extractorLambda);
    extractorLambda.addToRolePolicy(new iam.PolicyStatement({
      actions: ['textract:StartDocumentTextDetection', 'textract:GetDocumentTextDetection'],
      resources: ['*'], // Textract doesn't use ARNs for standard operations
    }));
    // Trigger Extractor on S3 Upload
    rawReportsBucket.addEventNotification(s3.EventType.OBJECT_CREATED, new s3n.LambdaDestination(extractorLambda));

    // Analyzer Permissions & Triggers
    eventBus.grantPutEventsTo(analyzerLambda);
    analyzerLambda.addToRolePolicy(new iam.PolicyStatement({
      actions: ['bedrock:InvokeModel'],
      resources: ['arn:aws:bedrock:*::foundation-model/anthropic.claude-3-5-sonnet-20240620-v1:0'],
    }));
    // Trigger Analyzer when Extractor finishes
    new events.Rule(this, 'TextExtractedRule', {
      eventBus,
      eventPattern: { source: ['guthealth.system'], detailType: ['TextExtracted'] },
      targets: [new targets.LambdaFunction(analyzerLambda)],
    });

    // Writer Permissions & Triggers
    consultationTable.grantWriteData(writerLambda);
    // Trigger Writer when Analyzer finishes
    new events.Rule(this, 'AnalysisCompleteRule', {
      eventBus,
      eventPattern: { source: ['guthealth.system'], detailType: ['AnalysisComplete'] },
      targets: [new targets.LambdaFunction(writerLambda)],
    });

    // Feedback Permissions
    feedbackTable.grantWriteData(feedbackLambda);

    // ========================================================================
    // 4.5 API GATEWAY & THE UPLOAD LAMBDA
    // ========================================================================
    
    // Create the Upload Lambda
    const uploadLambda = new nodejs.NodejsFunction(this, 'UploadLambda', {
      ...lambdaProps,
      entry: path.join(__dirname, 'lambdas/upload/index.ts'),
      environment: { BUCKET_NAME: rawReportsBucket.bucketName }
    });

    // Grant the Upload Lambda permission to generate URLs for the S3 bucket
    rawReportsBucket.grantPut(uploadLambda);

    // Create the REST API
    const api = new apigateway.RestApi(this, 'GutHealthApi', {
      restApiName: 'Gut Health Consultancy API',
      description: 'Handles requests from the React Dashboard.',
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS, // Update for production
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: ['Content-Type', 'Authorization'],
      },
    });

    // Wire up: GET /upload -> uploadLambda
    const uploadResource = api.root.addResource('upload');
    uploadResource.addMethod('GET', new apigateway.LambdaIntegration(uploadLambda));

    // Wire up: POST /feedback -> feedbackLambda
    const feedbackResource = api.root.addResource('feedback');
    feedbackResource.addMethod('POST', new apigateway.LambdaIntegration(feedbackLambda));
    
    // Add the API URL to our outputs so we can easily copy it to React
    new cdk.CfnOutput(this, 'ApiEndpoint', { value: api.url });

    // ========================================================================
    // 5. OUTPUTS
    // ========================================================================
    new cdk.CfnOutput(this, 'ReportsBucketName', { value: rawReportsBucket.bucketName });
    new cdk.CfnOutput(this, 'ConsultationTableName', { value: consultationTable.tableName });
  }
}