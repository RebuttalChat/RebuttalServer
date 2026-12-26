import fs from 'fs';
import { resolve_any_upload_file } from '../helpers.ts';
import { mime_from_filename } from '../upload_media.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_set_server_image: v1_packet_handler<'set_server_image'> = async (server, socket, packet) => {
    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
        return;
    }
    if (packet.path !== null) {
        const disk_path = resolve_any_upload_file(packet.path);
        if (!disk_path || !fs.existsSync(disk_path)) {
            server.sendTo(socket, { type: 'warning', reason: 'Server image upload not found' });
            return;
        }
        if (!mime_from_filename(disk_path).startsWith('image/')) {
            server.sendTo(socket, { type: 'warning', reason: 'Server image upload must be an image' });
            return;
        }
    }
    server.config.serverimg = packet.path ?? '';
    server.saveConfig();
    server.sendUpdateServer();
};
