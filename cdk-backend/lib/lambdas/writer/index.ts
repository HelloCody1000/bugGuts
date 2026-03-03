import { EventBridgeEvent } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';

const client = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(client);

// Passed in via CDK environment variables later
const TABLE_NAME = process.env.TABLE_NAME!; 

export const handler = async (event: EventBridgeEvent<'AnalysisComplete', any>): Promise<void> => {
  const { fileName, analyzedData } = event.detail;
  console.log(`Writing report to DB for: ${fileName}`);

  const putCmd = new PutCommand({
    TableName: TABLE_NAME,
    Item: {
      clientId: 'pending-assignment', // Update this when auth is added
      reportId: fileName,
      data: analyzedData,
      status: 'DRAFT_FROM_AI',
      timestamp: new Date().toISOString()
    }
  });

  await docClient.send(putCmd);
  console.log('Successfully saved to DynamoDB.');
};