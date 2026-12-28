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
  let answer: unknown;
  try {
    response = await fetch(`/api/admin/${path}`, {
      method,
      headers: body === undefined || body instanceof Blob ? undefined : { "Content-Type": "application/json" },
      body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
    });
    answer = await response.json();
  } catch {
    // No connection, or a proxy's error page instead of an answer.
    throw new ApiError(0, admin.errors.unreachable);
  }
  if (!response.ok) throw new ApiError(response.status, (answer as { error?: string }).error ?? admin.errors.unreachable);
  return answer as T;
}

const LONGEST_SIDE = 1920;

/** Resizes a photo in the browser: phone photos upload quickly, and lose the location and device details stored inside them. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  const canvas = document.createElement("canvas");
  if (bitmap) {
    const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  }
  // Browsers that can't write WebP return a PNG here, which the server accepts too.
  const blob = bitmap && (await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.85)));
  if (!blob) throw new ApiError(0, admin.errors.photo);
  return blob;
}

export async function uploadPhoto(file: File): Promise<string> {
  return (await call<{ photo: string }>("POST", "photos", await shrink(file))).photo;
}

export const messageOf = (error: unknown): string => (error instanceof ApiError ? error.message : admin.errors.unreachable);
