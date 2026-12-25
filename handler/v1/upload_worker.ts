import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { parentPort, workerData } from 'worker_threads';
import { fileTypeFromFile } from 'file-type';
import { parseFile } from 'music-metadata';
import sharp from 'sharp';
import { allowed_mime_to_ext } from './upload_media.ts';

export interface UploadWorkerInput {
    temp_path: string;
    thumb_temp_path: string;
    ffmpeg_available: boolean;
}

export interface UploadWorkerOutput {
    ok: boolean;
    error?: string;
    status?: number;
    mime_type?: string;
    canonical_ext?: string;
    duration?: number;
    has_thumbnail?: boolean;
}

const transcode_to_mp4_mimes = new Set([
    'video/ogg',
    'video/x-matroska',
    'video/quicktime',
]);

let ffmpeg_available_cache: boolean | null = null;

function check_ffmpeg_available(): Promise<boolean> {
    if (ffmpeg_available_cache !== null) {
        return Promise.resolve(ffmpeg_available_cache);
    }
    return new Promise((resolve) => {
        execFile('ffmpeg', ['-version'], { timeout: 3000, windowsHide: true }, (err) => {
            ffmpeg_available_cache = err === null;
            resolve(ffmpeg_available_cache);
        });
    });
}

function transcode_to_mp4(input_path: string, output_mp4: string): Promise<boolean> {
    return new Promise((resolve) => {
        const safe_input = path.resolve(input_path);
        const safe_output = path.resolve(output_mp4);
        const args = [
            '-hide_banner',
            '-loglevel', 'error',
            '-nostdin',
            '-protocol_whitelist', 'file',
            '-i', safe_input,
            '-c:v', 'libx264',
            '-preset', 'veryfast',
            '-crf', '23',
            '-pix_fmt', 'yuv420p',
            '-c:a', 'aac',
            '-b:a', '128k',
            '-movflags', '+faststart',
            '-y',
            safe_output,
        ];

        execFile(
            'ffmpeg',
            args,
            { timeout: 60_000, windowsHide: true },
            (err) => resolve(err === null),
        );
    });
}

function extract_video_frame_png(input_path: string, seek_seconds: number): Promise<Buffer | null> {
    return new Promise((resolve) => {
        const safe_input = path.resolve(input_path);
        const args = [
            '-hide_banner',
            '-loglevel', 'error',
            '-nostdin',
            '-protocol_whitelist', 'file,pipe',
            ...(seek_seconds > 0 ? ['-ss', String(seek_seconds)] : []),
            '-i', safe_input,
            '-frames:v', '1',
            '-an',
            '-sn',
            '-dn',
            '-vf', "scale='min(640,iw)':-2",
            '-threads', '1',
            '-f', 'image2pipe',
            '-vcodec', 'png',
            '-',
        ];

        execFile(
            'ffmpeg',
            args,
            {
                encoding: 'buffer',
                maxBuffer: 15 * 1024 * 1024,
                timeout: 8000,
                windowsHide: true,
            },
            (err, stdout) => {
                if (err || !stdout || stdout.length === 0) {
                    resolve(null);
                    return;
                }
                resolve(stdout);
            },
        );
    });
}

async function generate_video_thumbnail(
    input_path: string,
    output_webp: string,
    duration: number,
): Promise<boolean> {
    if (!(await check_ffmpeg_available())) {
        return false;
    }

    const seek_target = duration >= 1.5 ? 1 : Math.max(0, Number((duration * 0.25).toFixed(2)));
    let frame_buf = await extract_video_frame_png(input_path, seek_target);
    if (!frame_buf && seek_target > 0) {
        frame_buf = await extract_video_frame_png(input_path, 0);
    }
    if (!frame_buf) {
        return false;
    }

    try {
        await sharp(frame_buf)
            .resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 80 })
            .toFile(output_webp);
        return true;
    } catch {
        return false;
    }
}

function render_waveform_svg(samples: Float32Array, bars = 64, width = 320, height = 80): string {
    const step = Math.max(1, Math.floor(samples.length / bars));
    const bar_width = width / bars;
    const rects: string[] = [];

    for (let i = 0; i < bars; i++) {
        let peak = 0;
        const start = i * step;
        const end = Math.min(start + step, samples.length);
        for (let j = start; j < end; j++) {
            const abs = Math.abs(samples[j]);
            if (abs > peak) {
                peak = abs;
            }
        }
        const bar_height = Math.max(4, Math.round(peak * (height - 8)));
        const x = (i * bar_width + bar_width * 0.15).toFixed(1);
        const w = (bar_width * 0.7).toFixed(1);
        const y = ((height - bar_height) / 2).toFixed(1);
        rects.push(`<rect x="${x}" y="${y}" width="${w}" height="${bar_height}" rx="2" fill="#5865F2"/>`);
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${rects.join('')}</svg>`;
}

async function generate_audio_waveform(input_path: string, output_webp: string): Promise<boolean> {
    try {
        const { default: audio_decode } = await import('audio-decode');
        const raw = await fs.promises.readFile(input_path);
        const decoded = await audio_decode(raw);
        const channel = decoded.channelData[0];
        if (!channel || channel.length === 0) {
            return false;
        }
        const svg = render_waveform_svg(channel);
        await sharp(Buffer.from(svg)).webp({ quality: 80 }).toFile(output_webp);
        return true;
    } catch {
        return false;
    }
}

async function process_upload(input: UploadWorkerInput): Promise<UploadWorkerOutput> {
    const detected = await fileTypeFromFile(input.temp_path);
    const mime_type = detected?.mime.split(';')[0].trim().toLowerCase();
    if (!mime_type || !(mime_type in allowed_mime_to_ext)) {
        const det = detected == null ? 'not detected' : detected.mime;
        return {
            ok: false,
            status: 415,
            error: 'Unsupported or unrecognized media type: ' + det,
        };
    }

    const canonical_ext = allowed_mime_to_ext[mime_type];

    if (mime_type.startsWith('image/')) {
        try {
            const meta = await sharp(input.temp_path, { animated: true }).metadata();
            if (!meta.width || !meta.height) {
                return { ok: false, status: 400, error: 'Invalid image dimensions' };
            }
            await sharp(input.temp_path)
                .resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true })
                .webp({ quality: 80 })
                .toFile(input.thumb_temp_path);

            return {
                ok: true,
                mime_type,
                canonical_ext,
                has_thumbnail: true,
            };
        } catch {
            return { ok: false, status: 400, error: 'Corrupt or invalid image file' };
        }
    }

    if (
        mime_type.startsWith('video/') ||
        mime_type.startsWith('audio/') ||
        mime_type === 'application/ogg'
    ) {
        let duration: number | undefined;
        let resolved_mime = mime_type;
        let resolved_ext = canonical_ext;
        try {
            const parsed = await parseFile(input.temp_path, { duration: true });
            duration = parsed.format.duration;
            if (!duration || duration <= 0) {
                return { ok: false, status: 400, error: 'Invalid or zero-duration media file' };
            }
            if (mime_type === 'application/ogg') {
                const has_video = parsed.format.trackInfo?.some((t) => t.type === 1) ?? false;
                if (has_video) {
                    resolved_mime = 'video/ogg';
                    resolved_ext = 'ogv';
                } else {
                    resolved_mime = 'audio/ogg';
                    resolved_ext = 'ogg';
                }
            }
        } catch {
            return { ok: false, status: 400, error: 'Corrupt or unreadable media container' };
        }

        let has_thumbnail = false;
        if (resolved_mime.startsWith('audio/')) {
            has_thumbnail = await generate_audio_waveform(input.temp_path, input.thumb_temp_path);
        } else if (resolved_mime.startsWith('video/')) {
            has_thumbnail = await generate_video_thumbnail(input.temp_path, input.thumb_temp_path, duration);

            if (transcode_to_mp4_mimes.has(resolved_mime) && (await check_ffmpeg_available())) {
                const transcoded_path = `${input.temp_path}.mp4`;
                const ok = await transcode_to_mp4(input.temp_path, transcoded_path);
                if (ok) {
                    await fs.promises.rename(transcoded_path, input.temp_path);
                    resolved_mime = 'video/mp4';
                    resolved_ext = 'mp4';
                } else {
                    await fs.promises.unlink(transcoded_path).catch(() => { });
                }
            }
        }

        return {
            ok: true,
            mime_type: resolved_mime,
            canonical_ext: resolved_ext,
            duration,
            has_thumbnail,
        };
    }

    return { ok: false, status: 415, error: 'Unsupported media type' };
}

// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
process_upload(workerData as UploadWorkerInput)
    .then((res) => parentPort?.postMessage(res))
    .catch((err: unknown) => {
        parentPort?.postMessage({
            ok: false,
            status: 500,
            error: err instanceof Error ? err.message : 'Upload processing error',
        } satisfies UploadWorkerOutput);
    });
