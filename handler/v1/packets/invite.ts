import { v4 as uuidv4 } from 'uuid';
import { type v1_packet_handler } from '../types.ts';

export const handle_invite: v1_packet_handler<'invite'> = async (server, socket, packet) => {
    const uuid = uuidv4();
    if (await server.storage.getAccountPermission(socket.id, 'inviteUserAny')) {
        await server.storage.generateSignUp(packet.group_name, uuid);
        server.sendTo(socket, {
            type: 'invite',
            invite_code: uuid,
        });
    } else {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Permission denied',
        });
    }
};
