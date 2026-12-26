import { type v1_packet_handler } from '../types.ts';

export const handle_update_group: v1_packet_handler<'update_group'> = async (server, socket, packet) => {
    if (!(await server.storage.getAccountPermission(socket.id, 'setGroupPerm'))) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Permission denied "setGroupPerm"',
        });
        return;
    }

    if (!packet.group_name || !Array.isArray(packet.changes)) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Not enough info',
        });
        return;
    }

    for (const change of packet.changes) {
        if (change.add !== undefined) {
            await server.storage.addGroupPermission(packet.group_name, change.add);
        }
        if (change.remove !== undefined) {
            await server.storage.removeGroupPermission(packet.group_name, change.remove);
        }
    }

    const groups = await server.getGroups();
    server.sendToAllV1({
        type: 'update_groups',
        groups,
    });

    const updated_perms = groups[packet.group_name] ?? [];
    for (const client of server.connections) {
        if (client.protocol_version !== 'v1' || !client.id) continue;
        const acc = await server.storage.getAccountByID(client.id);
        if (acc && acc.group === packet.group_name) {
            server.sendTo(client, {
                type: 'update_perms',
                perms: updated_perms,
            });
        }
    }
};

