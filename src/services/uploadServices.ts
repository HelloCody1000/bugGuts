// src/services/uploadService.ts

const API_URL = import.meta.env.VITE_API_URL;

// Purpose 1: Talk to API Gateway to get the secure URL
export const fetchPresignedUrl = async (fileName: string): Promise<string> => {
  const response = await fetch(`${API_URL}/upload?fileName=${encodeURIComponent(fileName)}`);
  
  if (!response.ok) {
    throw new Error('Failed to connect to the secure server to get upload permissions.');
  }
  
  const data = await response.json();
  return data.uploadUrl;
};

// Purpose 2: Push the raw file directly to the S3 bucket
export const pushFileToS3 = async (file: File, uploadUrl: string): Promise<void> => {
  const uploadResponse = await fetch(uploadUrl, {
    method: 'PUT',
    body: file,
    headers: {
      'Content-Type': 'application/pdf',
    },
  });

  if (!uploadResponse.ok) {
    throw new Error('Failed to upload the file to S3 storage.');
  }
};

// Purpose 3: The Orchestrator (Calls 1 and 2 in order)
export const processReportUpload = async (file: File): Promise<void> => {
  const uploadUrl = await fetchPresignedUrl(file.name);
  await pushFileToS3(file, uploadUrl);
};