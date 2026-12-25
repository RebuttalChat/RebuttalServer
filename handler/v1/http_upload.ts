import fs from 'fs';
import os from 'os';
import path from 'path';
import { Worker } from 'worker_threads';
import { v4 as uuidv4 } from 'uuid';
import type { Request, Response } from 'express';
import type { rebuttalInternal } from '../../types.ts';
import { upload_manager } from './upload_manager.ts';
import {
    max_upload_bytes,
} from './upload_media.ts';
import type { UploadWorkerInput, UploadWorkerOutput } from './upload_worker.ts';
import { execFile } from 'child_process';
import { Busboy } from '@fastify/busboy';

const worker_file_path = path.resolve('./handler/v1/upload_worker.ts');
let ffmpeg_available = false;

function check_ffmpeg_on_startup(): void {
    execFile('ffmpeg', ['-version'], { timeout: 3000, windowsHide: true }, (err) => {
        ffmpeg_available = err === null;
        if (!ffmpeg_available) {
            console.warn('[upload] ffmpeg not found on PATH; video uploads will be declined.');
        }
    });
}
function run_upload_worker(input: UploadWorkerInput): Promise<UploadWorkerOutput> {
    return new Promise((resolve, reject) => {
        const worker = new Worker(worker_file_path, {
            workerData: input,
        });
        worker.once('message', (msg: UploadWorkerOutput) => resolve(msg));
        worker.once('error', (err: unknown) => {
            reject(err instanceof Error ? err : new Error(String(err)));
        });
        worker.once('exit', (code) => {
            if (code !== 0) {
                reject(new Error(`Upload worker exited with code ${code}`));
            }
        });
    });
}

async function safe_unlink(file_path: string): Promise<void> {
    try {
        await fs.promises.unlink(file_path);
    } catch {
        // Ignore missing temp files
    }
}

export function register_upload_route(rebuttal: rebuttalInternal): void {
    check_ffmpeg_on_startup();
    rebuttal.app.post('/upload', async (req: Request, res: Response) => {
        try {
            const user_id = req.header('X-User-Id')?.trim();
            const conn_id = req.header('X-Conn-Id')?.trim();
            const raw_password_header = req.header('X-Password')?.trim();

            if (!user_id || !conn_id || !raw_password_header) {
                res.status(401).json({ error: 'Missing authentication headers' });
                return;
            }

            const password = Buffer.from(raw_password_header, 'base64').toString('utf8');


            const trust = await rebuttal.storage.getDeviceTrust(conn_id);
            if (!trust || trust.user_id !== user_id) {
                res.status(401).json({ error: 'Invalid or untrusted device' });
                return;
            }

            const account = await rebuttal.storage.getAccountByID(user_id);
            if (!account) {
                res.status(401).json({ error: 'Invalid credentials' });
                return;
            }

            const authed = await rebuttal.storage.getAccountByLogin(account.email, password);
            if (!authed || authed.id !== user_id) {
                res.status(401).json({ error: 'Invalid credentials' });
                return;
            }

            const content_type = req.headers['content-type'];
            if (!content_type || !content_type.includes('multipart/form-data')) {
                res.status(400).json({ error: 'Expected multipart/form-data' });
                return;
            }

            await fs.promises.mkdir('./uploads', { recursive: true });

            const upload_uuid = uuidv4();
            const temp_path = path.join(os.tmpdir(), `rebuttal_up_${upload_uuid}`);
            const thumb_temp_path = path.join(os.tmpdir(), `rebuttal_thumb_${upload_uuid}.webp`);

            let original_file_name = 'file';
            let file_received = false;
            let aborted_status: number | null = null;
            let aborted_reason = '';

            try {
                await new Promise<void>((resolve, reject) => {
                    const bb = new Busboy({
                        headers: { ...req.headers, 'content-type': content_type },
                        limits: {
                            files: 1,
                            fileSize: max_upload_bytes,
                        },
                    });

                    let write_promise: Promise<void> | null = null;

                    bb.on('file', (_fieldname, file_stream, filename) => {
                        if (file_received) {
                            file_stream.resume();
                            return;
                        }
                        file_received = true;
                        original_file_name = filename || 'file';

                        const out_stream = fs.createWriteStream(temp_path);
                        file_stream.on('limit', () => {
                            aborted_status = 413;
                            aborted_reason = 'File exceeds maximum allowed size';
                            out_stream.destroy();
                            req.unpipe(bb);
                            resolve();
                        });

                        write_promise = new Promise<void>((res_w, rej_w) => {
                            out_stream.on('finish', () => res_w());
                            out_stream.on('error', (err) => rej_w(err));
                            file_stream.on('error', (err) => rej_w(err));
                        });

                        file_stream.pipe(out_stream);
                    });

                    bb.on('finish', () => {
                        if (aborted_status !== null) {
                            resolve();
                            return;
                        }
                        if (!write_promise) {
                            resolve();
                            return;
                        }
                        write_promise.then(() => resolve()).catch(reject);
                    });

                    bb.on('error', (err: unknown) => {
                        reject(err instanceof Error ? err : new Error(String(err)));
                    });
                    req.on('error', (err) => reject(err));
                    req.pipe(bb);
                });
            } catch {
                await safe_unlink(temp_path);
                await safe_unlink(thumb_temp_path);
                if (!res.headersSent) {
                    res.status(400).json({ error: 'Malformed multipart upload' });
                }
                return;
            }

            if (aborted_status !== null) {
                await safe_unlink(temp_path);
                await safe_unlink(thumb_temp_path);
                res.status(aborted_status).json({ error: aborted_reason });
                return;
            }

            if (!file_received) {
                await safe_unlink(temp_path);
                res.status(400).json({ error: 'No file provided in upload' });
                return;
            }

            let result: UploadWorkerOutput;
            try {
                result = await run_upload_worker({
                    temp_path,
                    thumb_temp_path,
                    ffmpeg_available,
                });
            } catch (err) {
                console.error('Upload worker failed:', err);
                await safe_unlink(temp_path);
                await safe_unlink(thumb_temp_path);
                res.status(500).json({ error: 'Upload processing failed' });
                return;
            }
            if (!result.ok || !result.mime_type || !result.canonical_ext) {
                if ((result.status ?? 400) >= 500) {
                    console.error('Upload worker error:', result.error);
                }
                await safe_unlink(temp_path);
                await safe_unlink(thumb_temp_path);
                res.status(result.status ?? 400).json({ error: result.error ?? 'Invalid media file' });
                return;
            }

            const created_upload = await upload_manager.commit_upload({
                namespace: user_id,
                upload_uuid,
                original_file_name,
                canonical_ext: result.canonical_ext,
                mime_type: result.mime_type,
                temp_path,
                thumb_temp_path,
                has_thumbnail: result.has_thumbnail ?? false,
                duration: result.duration,
            });

            const uploads = await upload_manager.list_user_uploads(user_id);
            rebuttal.sendToID(user_id, {
                type: 'update_uploads',
                user_id,
                uploads,
            });

            res.status(200).json(created_upload);
        } catch (err) {
            if (!res.headersSent) {
                res.status(500).json({
                    error: err instanceof Error ? err.message : String(err),
                    stack: err instanceof Error ? err.stack : undefined,
                });
            }
        }
    });
}
