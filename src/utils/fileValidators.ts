// src/utils/fileValidators.ts

export const validateMedicalReport = (file: File) => {
  // 1. Check if file exists
  if (!file) {
    return { isValid: false, errorMessage: 'No file selected.' };
  }

  // 2. Check file type
  if (file.type !== 'application/pdf') {
    return { isValid: false, errorMessage: 'Please upload a valid PDF lab report.' };
  }

  // 3. Check file size (e.g., max 10MB)
  const MAX_SIZE_MB = 10;
  if (file.size > MAX_SIZE_MB * 1024 * 1024) {
    return { isValid: false, errorMessage: `File is too large. Maximum size is ${MAX_SIZE_MB}MB.` };
  }

  return { isValid: true, errorMessage: '' };
};