import fs from 'fs';
import path from 'path';
import sizeOfImage from 'buffer-image-size';
import { Buffer } from 'node:buffer';
import { v4 as uuidv4 } from 'uuid';
import { type v1_shared_upload } from '../../../protocol/iface/v1/shared.iface.ts';
import { list_user_uploads } from '../helpers.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_upload: v1_packet_handler<'upload'> = async (server, socket, packet) => {
    if (!packet.file_name || !packet.raw_file) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Not enough info',
            req_id: packet.req_id,
        });
        server.sendTo(socket, {
            type: 'upload_receipt',
            req_id: packet.req_id,
            upload: undefined,
        });
        return;
    }

    const clean_b64 = packet.raw_file.replace(/\s+/g, '');
    if (
        clean_b64.length === 0 ||
        clean_b64.length % 4 !== 0 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(clean_b64)
    ) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Invalid base64 upload',
            req_id: packet.req_id,
        });
        server.sendTo(socket, {
            type: 'upload_receipt',
            req_id: packet.req_id,
            upload: undefined,
        });
        return;
    }

    const buffer = Buffer.from(clean_b64, 'base64');
    try {
        const dim = sizeOfImage(buffer);
        if (!dim.width || !dim.height) {
            server.sendTo(socket, {
                type: 'warning',
                reason: 'Invalid image upload',
                req_id: packet.req_id,
            });
            server.sendTo(socket, {
                type: 'upload_receipt',
                req_id: packet.req_id,
                upload: undefined,
            });
            return;
        }
    } catch {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Invalid image upload',
            req_id: packet.req_id,
        });
        server.sendTo(socket, {
            type: 'upload_receipt',
            req_id: packet.req_id,
            upload: undefined,
        });
        return;
    }

    try {
        await fs.promises.mkdir(path.join('./uploads', socket.id), {
            recursive: true,
        });
        const reg = /[^a-z0-9-_.]/gi;
        const clean_name = path.basename(packet.file_name).replace(reg, '') || 'file';
        const saved_name = `${uuidv4()}_${clean_name}`;
        const disk_path = path.join('./uploads', socket.id, saved_name);
        await fs.promises.writeFile(disk_path, buffer);

        const stat = await fs.promises.stat(disk_path);
        const created_upload: v1_shared_upload = {
            path: `/uploads/${socket.id}/${saved_name}`,
            file_name: saved_name,
            user_id: socket.id,
            uploaded_at: Math.floor(stat.mtimeMs),
            size: stat.size,
        };

        server.sendTo(socket, {
            type: 'upload_receipt',
            req_id: packet.req_id,
            upload: created_upload,
        });

        const uploads = await list_user_uploads(socket.id);
        server.sendTo(socket, {
            type: 'update_uploads',
            user_id: socket.id,
            uploads,
        });
    } catch (err) {
        console.error('Failed to save upload:', err);
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Failed to save upload',
            req_id: packet.req_id,
        });
        server.sendTo(socket, {
            type: 'upload_receipt',
            req_id: packet.req_id,
            upload: undefined,
        });
    }
};
