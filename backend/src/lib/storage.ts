/**
 * File storage for QR logos. Uses Cloudinary when configured, otherwise local disk
 * (served from /uploads). Local disk is fine for development; on ephemeral hosts
 * such as Render, configure Cloudinary.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import axios from 'axios';
import { env, features } from '../config/env';

export async function storeImage(buffer: Buffer, ext: 'png' | 'jpg' | 'webp' | 'svg'): Promise<string> {
  const id = crypto.randomBytes(12).toString('hex');
  if (features.cloudinary) {
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = 'linknova/qr-logos';
    const toSign = `folder=${folder}&public_id=${id}&timestamp=${timestamp}${env.CLOUDINARY_API_SECRET}`;
    const signature = crypto.createHash('sha1').update(toSign).digest('hex');
    const form = new FormData();
    form.append('file', `data:image/${ext === 'svg' ? 'svg+xml' : ext};base64,${buffer.toString('base64')}`);
    form.append('api_key', env.CLOUDINARY_API_KEY!);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('public_id', id);
    form.append('signature', signature);
    const res = await axios.post(`https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`, form);
    return res.data.secure_url as string;
  }
  const dir = path.resolve(env.UPLOAD_DIR);
  await fs.mkdir(dir, { recursive: true });
  const name = `${id}.${ext}`;
  await fs.writeFile(path.join(dir, name), buffer);
  return `${env.API_URL}/uploads/${name}`;
}

/** Reads a logo back for QR rendering. Only our own storage URLs are accepted (no SSRF). */
export async function loadStoredImage(url: string): Promise<Buffer | null> {
  const localPrefix = `${env.API_URL}/uploads/`;
  if (url.startsWith(localPrefix)) {
    const name = path.basename(url.slice(localPrefix.length));
    if (!/^[a-f0-9]{24}\.(png|jpg|webp|svg)$/.test(name)) return null;
    try {
      return await fs.readFile(path.join(path.resolve(env.UPLOAD_DIR), name));
    } catch {
      return null;
    }
  }
  if (features.cloudinary && url.startsWith(`https://res.cloudinary.com/${env.CLOUDINARY_CLOUD_NAME}/`)) {
    const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 5000, maxContentLength: 2_000_000 });
    return Buffer.from(res.data);
  }
  return null;
}
