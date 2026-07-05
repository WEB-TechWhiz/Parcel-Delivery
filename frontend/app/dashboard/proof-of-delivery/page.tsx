'use client';

import { useState, FormEvent, ChangeEvent } from 'react';
import { Upload, FileCheck, AlertCircle, Loader2, File } from 'lucide-react';

interface PodUpload {
  id: string;
  taskId: string;
  fileName: string;
  type: 'DELIVERY_PHOTO' | 'SIGNATURE';
  status: 'PENDING' | 'UPLOADING' | 'COMPLETED' | 'FAILED';
  uploadedAt?: string;
}

export default function ProofOfDeliveryPage() {
  const [uploads, setUploads] = useState<PodUpload[]>([
    {
      id: '1',
      taskId: 'task-001',
      fileName: 'delivery-photo-task-001.jpg',
      type: 'DELIVERY_PHOTO',
      status: 'COMPLETED',
      uploadedAt: '2024-07-05',
    },
    {
      id: '2',
      taskId: 'task-002',
      fileName: 'signature-task-002.png',
      type: 'SIGNATURE',
      status: 'COMPLETED',
      uploadedAt: '2024-07-04',
    },
  ]);

  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      handleFile(e.target.files[0]);
    }
  };

  const handleFile = async (file: File) => {
    setUploading(true);

    // Simulate upload
    await new Promise((resolve) => setTimeout(resolve, 2000));

    const newUpload: PodUpload = {
      id: Date.now().toString(),
      taskId: `task-${Date.now()}`,
      fileName: file.name,
      type: 'DELIVERY_PHOTO',
      status: 'COMPLETED',
      uploadedAt: new Date().toISOString().split('T')[0],
    };

    setUploads([newUpload, ...uploads]);
    setUploading(false);
  };

  const completedCount = uploads.filter((u) => u.status === 'COMPLETED').length;
  const pendingCount = uploads.filter((u) => u.status === 'PENDING').length;

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-2">Proof of Delivery</h1>
        <p className="text-slate-600">
          Manage delivery photos and signatures
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <div className="card">
          <p className="text-sm text-slate-600 mb-2">Total Uploads</p>
          <p className="text-4xl font-bold">{uploads.length}</p>
        </div>
        <div className="card">
          <p className="text-sm text-slate-600 mb-2">Completed</p>
          <p className="text-4xl font-bold text-green-600">{completedCount}</p>
        </div>
        <div className="card">
          <p className="text-sm text-slate-600 mb-2">Pending</p>
          <p className="text-4xl font-bold text-amber-600">{pendingCount}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <div className="card">
            <h2 className="text-xl font-bold mb-6">Upload History</h2>

            {uploads.length === 0 ? (
              <div className="text-center py-8">
                <FileCheck className="w-12 h-12 text-slate-400 mx-auto mb-4" />
                <p className="text-slate-600">No uploads yet</p>
              </div>
            ) : (
              <div className="space-y-3">
                {uploads.map((upload) => (
                  <div
                    key={upload.id}
                    className="flex items-center justify-between p-4 bg-slate-50 rounded-lg border border-slate-200"
                  >
                    <div className="flex items-center gap-3">
                      <File className="w-5 h-5 text-slate-400" />
                      <div>
                        <p className="font-medium">{upload.fileName}</p>
                        <p className="text-sm text-slate-600">
                          Task: {upload.taskId}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span
                        className={`badge ${
                          upload.status === 'COMPLETED'
                            ? 'badge-success'
                            : upload.status === 'UPLOADING'
                            ? 'badge-info'
                            : upload.status === 'FAILED'
                            ? 'badge-danger'
                            : 'badge-warning'
                        }`}
                      >
                        {upload.status}
                      </span>
                      {upload.uploadedAt && (
                        <p className="text-sm text-slate-600 mt-2">
                          {upload.uploadedAt}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="card h-fit">
          <h2 className="text-xl font-bold mb-6">New Upload</h2>

          <div
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
              dragActive
                ? 'border-primary bg-blue-50'
                : 'border-slate-300 bg-slate-50'
            }`}
          >
            <Upload
              className={`w-8 h-8 mx-auto mb-3 ${
                dragActive ? 'text-primary' : 'text-slate-400'
              }`}
            />
            <p className="font-medium mb-1">
              {dragActive ? 'Drop file here' : 'Drag and drop your file'}
            </p>
            <p className="text-sm text-slate-600 mb-4">
              or click to browse
            </p>

            <input
              type="file"
              id="file-upload"
              onChange={handleChange}
              disabled={uploading}
              className="hidden"
              accept="image/jpeg,image/png,image/webp"
            />
            <label
              htmlFor="file-upload"
              className={`btn-primary inline-block cursor-pointer ${
                uploading ? 'opacity-50 cursor-not-allowed' : ''
              }`}
            >
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  Uploading...
                </>
              ) : (
                'Choose File'
              )}
            </label>

            <p className="text-xs text-slate-500 mt-4">
              Supported: JPG, PNG, WebP (Max 10MB)
            </p>
          </div>

          <div className="mt-6 p-4 bg-blue-50 rounded-lg border border-blue-200">
            <div className="flex gap-2 items-start">
              <AlertCircle className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-blue-900">Tip</p>
                <p className="text-sm text-blue-800 mt-1">
                  Clear photos with good lighting improve verification success rates.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
