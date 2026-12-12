import { type rebuttal } from '../types.ts';

export interface pluginInterface {
    plugin_name: string;
    start(server: rebuttal): Promise<void>;
}
