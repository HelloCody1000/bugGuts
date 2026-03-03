import { S3Event } from 'aws-lambda';
import { TextractClient, StartDocumentTextDetectionCommand } from '@aws-sdk/client-textract';
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';

const textract = new TextractClient({});
const eventBridge = new EventBridgeClient({});

export const handler = async (event: S3Event): Promise<void> => {
  const bucket = event.Records[0].s3.bucket.name;
  const key = decodeURIComponent(event.Records[0].s3.object.key.replace(/\+/g, ' '));

  console.log(`Extracting: ${key} from ${bucket}`);

  // 1. Start OCR process for the PDF
  const textractCmd = new StartDocumentTextDetectionCommand({
    DocumentLocation: { S3Object: { Bucket: bucket, Name: key } }
  });
  const { JobId } = await textract.send(textractCmd);

  // 2. Broadcast that extraction has started
  const ebCmd = new PutEventsCommand({
    Entries: [{
      Source: 'guthealth.system',
      DetailType: 'TextExtracted',
      Detail: JSON.stringify({
        jobId: JobId,
        bucket: bucket,
        fileName: key,
        // For the sake of the MVP passing to the next step, we'll simulate the raw text output here.
        rawText: "Sample extracted text from PDF..." 
      }),
      EventBusName: 'default'
    }]
  });

  await eventBridge.send(ebCmd);
  console.log(`Event broadcasted for JobId: ${JobId}`);
};