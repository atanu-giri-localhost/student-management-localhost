'use client';

import { useEffect, useRef, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { ToastBanner } from '@/components/ui/toast';
import { apiFetch } from '@/lib/http/api-client';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_DOCUMENT_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

function formatBytes(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return '0 B';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Reusable private R2 upload, preview, download, and delete panel backed by `/api/v1/files`.
 *
 * @param {{
 *   ownerEntityType: 'STUDENT' | 'TEACHER' | 'PARENT' | 'INVOICE' | 'PAYMENT' | 'GENERAL',
 *   ownerEntityId: string,
 *   photoCategory?: 'STUDENT_PHOTO' | 'TEACHER_PHOTO' | 'DOCUMENT',
 *   photoFileId?: string | null,
 *   allowUpload?: boolean,
 *   allowDelete?: boolean,
 *   onPhotoUpdated?: (nextPhotoFileId: string | null) => void | Promise<void>,
 * }} props
 */
export function EntityFilesPanel({
  ownerEntityType,
  ownerEntityId,
  photoCategory = 'STUDENT_PHOTO',
  photoFileId = null,
  allowUpload = true,
  allowDelete = true,
  onPhotoUpdated,
}) {
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(Boolean(ownerEntityType && ownerEntityId));
  const [errorMsg, setErrorMsg] = useState('');
  const [uploadCategory, setUploadCategory] = useState(photoCategory);
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [brokenPreviewIds, setBrokenPreviewIds] = useState({});
  const [reloadTick, setReloadTick] = useState(0);
  const fileInputRef = useRef(null);

  function loadFiles() {
    if (!ownerEntityType || !ownerEntityId) {
      setFiles([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    setReloadTick((t) => t + 1);
  }

  useEffect(() => {
    if (!ownerEntityType || !ownerEntityId) return undefined;
    let cancelled = false;
    const qs = new URLSearchParams({
      ownerEntityType,
      ownerEntityId,
      page: '1',
      pageSize: '50',
    });
    apiFetch(`/api/v1/files?${qs.toString()}`)
      .then((res) => {
        if (cancelled) return;
        setFiles(Array.isArray(res?.data) ? res.data : []);
        setErrorMsg('');
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err?.message || 'Unable to load files.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ownerEntityType, ownerEntityId, reloadTick]);

  const activePhotoFile =
    (photoFileId ? files.find((f) => f.id === photoFileId) : null) ||
    files.find((f) => f.category === photoCategory) ||
    null;
  const effectivePhotoId = photoFileId || activePhotoFile?.id || null;

  async function handleUpload(event) {
    event.preventDefault();
    setActionError('');
    setActionSuccess('');

    if (!selectedFile) {
      setActionError('Choose a file to upload.');
      return;
    }
    if (selectedFile.size <= 0 || selectedFile.size > MAX_BYTES) {
      setActionError('File size must be between 1 byte and 5 MB.');
      return;
    }

    const isPhotoUpload = uploadCategory === 'STUDENT_PHOTO' || uploadCategory === 'TEACHER_PHOTO';
    const allowedSet = isPhotoUpload ? ALLOWED_IMAGE_MIMES : ALLOWED_DOCUMENT_MIMES;
    if (selectedFile.type && !allowedSet.has(selectedFile.type)) {
      setActionError(
        isPhotoUpload
          ? 'Photos must be JPEG, PNG, or WebP images.'
          : 'Allowed document types: JPEG, PNG, WebP, or PDF.'
      );
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('category', uploadCategory);
      formData.append('ownerEntityType', ownerEntityType);
      formData.append('ownerEntityId', ownerEntityId);

      const res = await apiFetch('/api/v1/files', {
        method: 'POST',
        body: formData,
      });
      const uploaded = res?.data ?? null;

      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      if (uploaded?.id && uploadCategory === photoCategory && typeof onPhotoUpdated === 'function') {
        await onPhotoUpdated(uploaded.id);
      }

      setActionSuccess('File uploaded.');
      loadFiles();
    } catch (err) {
      setActionError(err?.message || 'Unable to upload file.');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(fileId) {
    if (!fileId) return;
    setActionError('');
    setActionSuccess('');
    setDeletingId(fileId);
    try {
      await apiFetch(`/api/v1/files/${fileId}`, { method: 'DELETE' });
      if (fileId === effectivePhotoId && typeof onPhotoUpdated === 'function') {
        await onPhotoUpdated(null);
      }
      setActionSuccess('File deleted.');
      loadFiles();
    } catch (err) {
      setActionError(err?.message || 'Unable to delete file.');
    } finally {
      setDeletingId('');
    }
  }

  async function handleSetAsPhoto(fileId) {
    if (!fileId || typeof onPhotoUpdated !== 'function') return;
    setActionError('');
    setActionSuccess('');
    try {
      await onPhotoUpdated(fileId);
      setActionSuccess('Profile photo updated.');
    } catch (err) {
      setActionError(err?.message || 'Unable to set profile photo.');
    }
  }

  const supportsPhoto = photoCategory === 'STUDENT_PHOTO' || photoCategory === 'TEACHER_PHOTO';

  return (
    <Card>
      <CardHeader className="pb-3">
        <h2 className="font-serif text-lg font-semibold text-navy">Photos &amp; Documents</h2>
        <CardDescription>
          Private storage attachments (JPEG, PNG, WebP, or PDF up to 5 MB).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 pt-0">
        {actionError ? <ErrorBanner title="File action failed" message={actionError} /> : null}
        {actionSuccess ? (
          <ToastBanner
            variant="success"
            title={actionSuccess}
            onDismiss={() => setActionSuccess('')}
          />
        ) : null}

        {supportsPhoto ? (
          <div className="flex flex-col gap-4 rounded-xl border border-line bg-cream/40 px-3.5 py-3 sm:flex-row sm:items-center">
            {effectivePhotoId && !brokenPreviewIds[effectivePhotoId] ? (
              <img
                src={`/api/v1/files/${effectivePhotoId}`}
                alt={`${ownerEntityType.toLowerCase()} profile`}
                onError={() => setBrokenPreviewIds((prev) => ({ ...prev, [effectivePhotoId]: true }))}
                className="h-20 w-20 shrink-0 rounded-xl border border-line object-cover"
              />
            ) : (
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-dashed border-line bg-fk-surface text-xs text-fk-muted">
                No photo
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-semibold text-navy">Profile Photo</p>
              <p className="text-xs text-fk-muted">
                {effectivePhotoId
                  ? 'Active profile photo attached.'
                  : 'No profile photo linked yet.'}
              </p>
              {effectivePhotoId ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href={`/api/v1/files/${effectivePhotoId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({
                      variant: 'outline',
                      size: 'sm',
                      className: 'max-sm:min-h-[44px]',
                    })}
                  >
                    Open Original
                  </a>
                  {allowDelete ? (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      className="max-sm:min-h-[44px]"
                      disabled={deletingId === effectivePhotoId}
                      onClick={() => handleDelete(effectivePhotoId)}
                    >
                      {deletingId === effectivePhotoId ? 'Deleting…' : 'Remove Photo'}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {allowUpload ? (
          <form onSubmit={handleUpload} className="grid gap-3 border-t border-line pt-4 sm:grid-cols-12 sm:items-end">
            <div className="space-y-1.5 sm:col-span-4">
              <Label htmlFor={`file-cat-${ownerEntityId}`}>Category</Label>
              <Select
                id={`file-cat-${ownerEntityId}`}
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value)}
              >
                {supportsPhoto ? <option value={photoCategory}>{photoCategory}</option> : null}
                <option value="DOCUMENT">DOCUMENT</option>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-5">
              <Label htmlFor={`file-input-${ownerEntityId}`}>Choose File (max 5 MB)</Label>
              <Input
                ref={fileInputRef}
                id={`file-input-${ownerEntityId}`}
                type="file"
                accept={
                  uploadCategory === 'DOCUMENT'
                    ? 'image/jpeg,image/png,image/webp,application/pdf'
                    : 'image/jpeg,image/png,image/webp'
                }
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="cursor-pointer py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-3">
              <Button
                type="submit"
                disabled={uploading || !selectedFile}
                className="w-full max-sm:min-h-[44px]"
              >
                {uploading ? 'Uploading…' : 'Upload File'}
              </Button>
            </div>
          </form>
        ) : null}

        <div className="border-t border-line pt-4">
          {loading ? (
            <LoadingSkeleton rows={3} />
          ) : errorMsg ? (
            <ErrorBanner title="Could not load files" message={errorMsg} onRetry={loadFiles} />
          ) : files.length === 0 ? (
            <EmptyState
              variant="plain"
              title="No files uploaded"
              description="Upload a photo or document to attach it to this record."
            />
          ) : (
            <div className="space-y-2.5">
              {files.map((file) => {
                const isImage = file.mimeType?.startsWith('image/');
                const isCurrentPhoto = file.id === effectivePhotoId;
                return (
                  <div
                    key={file.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2 sm:flex-row sm:items-center"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {isImage && !brokenPreviewIds[file.id] ? (
                        <img
                          src={`/api/v1/files/${file.id}`}
                          alt={`${file.category} thumbnail`}
                          onError={() => setBrokenPreviewIds((prev) => ({ ...prev, [file.id]: true }))}
                          className="h-12 w-12 shrink-0 rounded-lg border border-line object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-line bg-fk-surface font-mono text-[10px] font-semibold text-fk-muted">
                          {file.mimeType === 'application/pdf' ? 'PDF' : 'FILE'}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={isCurrentPhoto ? 'success' : 'info'}>{file.category}</Badge>
                          {isCurrentPhoto ? <Badge variant="primary">Active Photo</Badge> : null}
                        </div>
                        <p className="mt-1 truncate text-xs text-fk-muted">
                          {file.mimeType} · {formatBytes(file.sizeBytes)}
                          {file.createdAt ? ` · Uploaded ${file.createdAt.slice(0, 10)}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <a
                        href={`/api/v1/files/${file.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonVariants({
                          variant: 'outline',
                          size: 'sm',
                          className: 'max-sm:min-h-[44px]',
                        })}
                      >
                        {isImage ? 'Preview' : 'Download'}
                      </a>
                      {supportsPhoto &&
                      file.category === photoCategory &&
                      !isCurrentPhoto &&
                      typeof onPhotoUpdated === 'function' ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="max-sm:min-h-[44px]"
                          onClick={() => handleSetAsPhoto(file.id)}
                        >
                          Set as Photo
                        </Button>
                      ) : null}
                      {allowDelete ? (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          className="max-sm:min-h-[44px]"
                          disabled={deletingId === file.id}
                          onClick={() => handleDelete(file.id)}
                        >
                          {deletingId === file.id ? 'Deleting…' : 'Delete'}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
