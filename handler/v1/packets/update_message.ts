import event from '../../../events.ts';
import { type v1_shared_upload, type v1_shared_message_real } from '../../../protocol/iface/v1/shared.iface.ts';
import { type v1_packet_handler } from '../types.ts';
import { upload_manager } from '../upload_manager.ts';

export const handle_update_message: v1_packet_handler<'update_message'> = async (server, socket, packet) => {
    if (!(await server.storage.getAccountPermission(socket.id, 'changeMessage'))) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Permission denied "changeMessage"',
        });
        return;
    }

    if (!packet.message || !packet.message.ref) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Not enough info',
        });
        return;
    }

    const { room_id, idx } = packet.message.ref;
    const previous_message = await server.storage.getMessage(room_id, idx);
    if (!previous_message) {
        return;
    }

    const delta = packet.message;
    let updated_attachments: v1_shared_upload[] = previous_message.attachment;
    if (delta.attachment !== undefined) {
        updated_attachments = [];
        for (const att_path of delta.attachment) {
            const resolved = await upload_manager.hydrate(att_path);
            if (resolved !== null) {
                updated_attachments.push(resolved);
            }
        }
    }

    const new_message: v1_shared_message_real = {
        ref: previous_message.ref,
        text: delta.text !== undefined ? delta.text : previous_message.text,
        url: delta.url !== undefined ? delta.url : previous_message.url,
        user_id: previous_message.user_id,
        tags: delta.tags !== undefined ? delta.tags : previous_message.tags,
        attachment: updated_attachments,
        reply: delta.reply !== undefined ? delta.reply : previous_message.reply,
        reacts: previous_message.reacts,
        type: previous_message.type,
        user_name: previous_message.user_name,
        img: previous_message.img,
        created_at: previous_message.created_at,
        edited_at: Date.now(),
    };

    const return_event = await event.trigger('messagechange', {
        roomUuid: room_id,
        newMessage: new_message,
        oldMessage: previous_message,
    });

    if (!return_event.cancelled) {
        await server.storage.updateMessage(new_message);
        const segment = Math.floor(idx / 5);
        const messages = await server.storage.getTextForRoom(room_id, segment);
        await server.sendToRoomMembers(room_id, {
            type: 'update_text',
            room_id,
            segment,
            messages,
        });
    }
};
