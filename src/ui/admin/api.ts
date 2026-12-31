import { admin, type DeletedProject, type Project } from "@/application/admin/admin";

export interface Listing {
  readonly projects: readonly Project[];
  readonly deleted: readonly DeletedProject[];
}

/** An answer the team should read; `status` is 0 when the server never answered. */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function call<T = Listing>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  let answer: { error?: string } | undefined;
  try {
    response = await fetch(`/api/admin/${path}`, {
      method,
      headers: body === undefined || body instanceof Blob ? undefined : { "Content-Type": "application/json" },
      body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, admin.errors.unreachable);
  }
  try {
    answer = await response.json();
  } catch {
    // A proxy's error page instead of an answer.
    throw new ApiError(response.status, response.status === 413 ? admin.errors.tooLarge : admin.errors.unreachable);
  }
  if (!response.ok) throw new ApiError(response.status, answer?.error ?? admin.errors.unreachable);
  return answer as T;
}

const LONGEST_SIDE = 1920;

/** Resizes a photo in the browser: phone photos upload quickly, and lose the location and device details stored inside them. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  const write = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  if (bitmap) {
    const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  }
  let blob = bitmap && (await write("image/webp"));
  if (blob && context && blob.type !== "image/webp") {
    // Safari can't write WebP and returns a PNG, often too large to upload. JPEG has no transparency, so put white behind.
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    blob = await write("image/jpeg");
  }
  if (!blob) throw new ApiError(0, admin.errors.photo);
  return blob;
}

export async function uploadPhoto(file: File): Promise<string> {
  return (await call<{ photo: string }>("POST", "photos", await shrink(file))).photo;
}

export const messageOf = (error: unknown): string => (error instanceof ApiError ? error.message : admin.errors.unreachable);
