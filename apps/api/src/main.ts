import { createApp } from './app.ts';
import { readConfig } from './config.ts';

const { port } = readConfig(process.env);

createApp().listen(port, (error) => {
  if (error) throw error;
  console.log(`API listening on port ${String(port)}`);
});
