import React, { useState, useRef } from 'react';
import { UploadCloud, FileText, CheckCircle, AlertCircle, Loader2 } from 'lucide-react';
import { validateMedicalReport } from '../utils/fileValidators';
import { processReportUpload } from '../services/uploadServices';

export default function ReportUploader() {
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    const { isValid, errorMessage } = validateMedicalReport(selectedFile);
    
    if (!isValid) {
      setErrorMessage(errorMessage);
      setStatus('error');
      setFile(null);
      return;
    }

    setFile(selectedFile);
    setStatus('idle');
    setErrorMessage('');
  };

  const executeUpload = async () => {
    if (!file) return;
    setStatus('uploading');

    try {
      await processReportUpload(file);
      setStatus('success');
    } catch (error: any) {
      console.error(error);
      setErrorMessage(error.message || 'An unexpected error occurred.');
      setStatus('error');
    }
  };

  return (
    <div className="max-w-xl mx-auto mt-12 p-8 bg-white rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] font-sans border border-slate-100">
      <div className="text-center mb-8">
        <h2 className="text-2xl font-semibold text-slate-800 tracking-tight">
          Upload Client Report
        </h2>
        <p className="text-slate-500 mt-2 text-sm">
          Drop a Tiny Health, Viome, or GI Map PDF to begin the AI analysis.
        </p>
      </div>

      <div 
        className={`relative flex flex-col items-center justify-center p-10 border-2 border-dashed rounded-2xl transition-colors duration-200 ease-in-out cursor-pointer
          ${file ? 'border-teal-400 bg-teal-50/30' : 'border-slate-200 bg-slate-50 hover:bg-slate-100 hover:border-slate-300'}
        `}
        onClick={() => fileInputRef.current?.click()}
      >
        <input 
          type="file" 
          ref={fileInputRef} 
          onChange={handleFileSelect} 
          accept="application/pdf" 
          className="hidden" 
        />
        
        {file ? (
          <div className="flex flex-col items-center text-teal-700">
            <FileText className="w-12 h-12 mb-3 text-teal-500" />
            <span className="font-medium">{file.name}</span>
            <span className="text-xs text-teal-600/70 mt-1">
              {(file.size / 1024 / 1024).toFixed(2)} MB
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-center text-slate-500">
            <div className="p-4 bg-white rounded-full shadow-sm mb-4">
              <UploadCloud className="w-8 h-8 text-slate-400" />
            </div>
            <span className="font-medium text-slate-700">Click to browse</span>
            <span className="text-sm mt-1">or drag and drop PDF here</span>
          </div>
        )}
      </div>

      {status === 'error' && (
        <div className="mt-4 p-4 rounded-xl bg-red-50 flex items-start text-red-600 text-sm border border-red-100">
          <AlertCircle className="w-5 h-5 mr-2 shrink-0" />
          <p>{errorMessage}</p>
        </div>
      )}

      {status === 'success' && (
        <div className="mt-4 p-4 rounded-xl bg-green-50 flex items-start text-green-700 text-sm border border-green-100">
          <CheckCircle className="w-5 h-5 mr-2 shrink-0 text-green-500" />
          <p>
            <span className="font-semibold block">Upload Complete!</span>
            The AI is analyzing the microbiome data. It will appear in your dashboard shortly.
          </p>
        </div>
      )}

      <button
        onClick={executeUpload}
        disabled={!file || status === 'uploading' || status === 'success'}
        className={`w-full mt-8 py-3.5 rounded-full font-medium transition-all duration-200 flex items-center justify-center
          ${!file || status === 'success' 
            ? 'bg-slate-100 text-slate-400 cursor-not-allowed' 
            : 'bg-teal-600 hover:bg-teal-700 text-white shadow-md hover:shadow-lg shadow-teal-600/20'
          }
        `}
      >
        {status === 'uploading' ? (
          <>
            <Loader2 className="w-5 h-5 mr-2 animate-spin" />
            Processing Securely...
          </>
        ) : (
          'Analyze Report'
        )}
      </button>
    </div>
  );
}