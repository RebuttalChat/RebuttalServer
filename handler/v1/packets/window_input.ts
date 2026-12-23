import event from '../../../events.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_window_input: v1_packet_handler<'window_input'> = async (_server, socket, packet) => {
    if (packet.input_id && packet.value && packet.all_inputs) {
        await event.trigger('userwindowinputcallback', {
            userUuid: socket.id,
            inputId: packet.input_id,
            value: packet.value,
            inputValues: packet.all_inputs,
            window_id: packet.window_id,
            ref: socket,
        });
    }
};

