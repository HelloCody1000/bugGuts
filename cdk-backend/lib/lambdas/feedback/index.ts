import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';

const client = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(client);

const FEEDBACK_TABLE = process.env.FEEDBACK_TABLE_NAME!;

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  console.log('Received feedback from dashboard');

  try {
    const body = JSON.parse(event.body || '{}');
    const { reportId, originalAiSuggestion, correctedSuggestion, biomarker } = body;

    const putCmd = new PutCommand({
      TableName: FEEDBACK_TABLE,
      Item: {
        feedbackId: `${reportId}-${Date.now()}`,
        reportId,
        biomarker,
        originalAiSuggestion,
        correctedSuggestion,
        timestamp: new Date().toISOString()
      }
    });

    await docClient.send(putCmd);

    return {
      statusCode: 200,
      headers: { 'Access-Control-Allow-Origin': '*' }, // Needed for React CORS
      body: JSON.stringify({ message: 'Feedback saved successfully.' })
    };
  } catch (error) {
    console.error(error);
    return {
      statusCode: 500,
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ message: 'Failed to save feedback.' })
    };
  }
};