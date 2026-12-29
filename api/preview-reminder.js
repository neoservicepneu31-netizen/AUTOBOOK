import { QueueClient } from '@vercel/queue';
import { deliverPreviewTest } from '../services/pushServer.js';

const queue = new QueueClient();
export default queue.handleNodeCallback(async message => {
  if (process.env.VERCEL_ENV === 'preview') await deliverPreviewTest(message);
});
