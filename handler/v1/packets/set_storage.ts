import { type v1_packet_handler } from '../types.ts';

export const handle_set_storage: v1_packet_handler<'set_storage'> = async (server, socket, packet) => {
    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
        return;
    }
    if (!['json', 'sqlite', 'mysql'].includes(packet.storage)) {
        server.sendTo(socket, { type: 'warning', reason: 'Unsupported storage backend' });
        return;
    }
    server.pending_restart_config.storage = packet.storage;
    server.config.storage = packet.storage;
    server.pending_restart_config.restart_required = true;
    server.saveConfig();
    await server.sendServerConfig();
};
