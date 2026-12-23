import event from '../../../events.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_context_option: v1_packet_handler<'context_option'> = async (_server, socket, packet) => {
    if (packet.context && packet.option && packet.value) {
        await event.trigger('usercontextmenucallback', {
            userUuid: socket.id,
            context: packet.context,
            option: packet.option,
            value: packet.value,
            ref: socket,
        });
    }
};

