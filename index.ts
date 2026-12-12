'use strict';
import { type config } from './types.ts';
import { load_config } from './config.ts';
import { create_rebuttal } from './server.ts';
import fs from 'fs';

if (!fs.existsSync("data")) {
    fs.mkdirSync("data");
}

const config_path = './config.json';
const config = load_config(config_path);
const rebuttal = await create_rebuttal(config, config_path);
rebuttal.listen(rebuttal.port, '0.0.0.0', () => { });
