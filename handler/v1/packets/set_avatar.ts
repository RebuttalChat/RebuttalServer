import fs from 'fs';
import { resolve_user_upload_file } from '../helpers.ts';
import { mime_from_filename } from '../upload_media.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_set_avatar: v1_packet_handler<'set_avatar'> = async (server, socket, packet) => {
    const user = await server.storage.getAccountByID(socket.id);
    if (!user) {
        return;
    }
    if (packet.path === null) {
        user.avatar = undefined;
    } else {
        const disk_path = resolve_user_upload_file(socket.id, packet.path);
        if (!disk_path || !fs.existsSync(disk_path)) {
            server.sendTo(socket, { type: 'warning', reason: 'Avatar upload not found' });
            return;
        }
        if (!mime_from_filename(disk_path).startsWith('image/')) {
            server.sendTo(socket, { type: 'warning', reason: 'Avatar upload must be an image' });
            return;
        }
        user.avatar = packet.path;
    }
    await server.storage.updateAccount(user);
    await server.sendUpdateUsers();
};
