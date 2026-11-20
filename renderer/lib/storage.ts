import { supabase } from "@/lib/supabase";

export type StorageBucket = "chat-attachments" | "avatars";

/**
 * Uploads an image through the storage-sign function.
 *
 * The function checks the session, picks the path (inside this user's own
 * folder) and returns a signed URL token. The browser then sends the file
 * straight to storage, so it never passes through the function and is only
 * limited by the bucket's size cap.
 */
export async function uploadImage(
  bucket: StorageBucket,
  file: Blob,
  contentType = "image/jpeg"
): Promise<{ path: string; publicUrl: string }> {
  const { data, error } = await supabase.functions.invoke("storage-sign", {
    body: { action: "upload", bucket, contentType },
  });
  if (error) throw error;
  if (!data?.path || !data?.token) {
    throw new Error(data?.error || "Could not get an upload slot");
  }

  const { error: uploadError } = await supabase.storage
    .from(bucket)
    .uploadToSignedUrl(data.path, data.token, file, { contentType });
  if (uploadError) throw uploadError;

  const {
    data: { publicUrl },
  } = supabase.storage.from(bucket).getPublicUrl(data.path);

  return { path: data.path, publicUrl };
}

/**
 * Deletes files from this user's own folder. Paths belonging to anyone else
 * are skipped by the function, never removed.
 */
export async function deleteFiles(
  bucket: StorageBucket,
  paths: string[]
): Promise<void> {
  if (paths.length === 0) return;

  const { data, error } = await supabase.functions.invoke("storage-sign", {
    body: { action: "delete", bucket, paths },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
}
