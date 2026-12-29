import mongoose from 'mongoose';

export type DbStatus = 'disconnected' | 'connected' | 'connecting' | 'disconnecting';

const READY_STATE: Record<number, DbStatus> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export async function connectDb(uri: string): Promise<void> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}

export function getDbStatus(): DbStatus {
  return READY_STATE[mongoose.connection.readyState] ?? 'disconnected';
}
