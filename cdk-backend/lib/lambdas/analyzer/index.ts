import { EventBridgeEvent } from 'aws-lambda';
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';

const bedrock = new BedrockRuntimeClient({});
const eventBridge = new EventBridgeClient({});

export const handler = async (event: EventBridgeEvent<'TextExtracted', any>): Promise<void> => {
  const { fileName, rawText } = event.detail;
  console.log(`Analyzing data for: ${fileName}`);

  // 1. Call Claude 3.5 Sonnet
  const prompt = `
    You are an expert maternal health analyst. 
    Extract the gut health biomarkers from the following text and return them strictly as a JSON object matching our MaternalGutReport interface.
    Text: ${rawText}
  `;

  const bedrockCmd = new InvokeModelCommand({
    modelId: 'anthropic.claude-3-5-sonnet-20240620-v1:0',
    contentType: 'application/json',
    accept: 'application/json',
    body: JSON.stringify({
      anthropic_version: "bedrock-2023-05-31",
      max_tokens: 1500,
      messages: [{ role: "user", content: prompt }]
    })
  });

  const response = await bedrock.send(bedrockCmd);
  const responseBody = JSON.parse(new TextDecoder().decode(response.body));
  const aiJsonResult = JSON.parse(responseBody.content[0].text);

  // 2. Broadcast the completed analysis
  const ebCmd = new PutEventsCommand({
    Entries: [{
      Source: 'guthealth.system',
      DetailType: 'AnalysisComplete',
      Detail: JSON.stringify({
        fileName: fileName,
        analyzedData: aiJsonResult
      }),
      EventBusName: 'default'
    }]
  });

  await eventBridge.send(ebCmd);
  console.log('Analysis complete and broadcasted.');
};