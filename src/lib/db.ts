import mongoose, { Schema, type Model } from 'mongoose';
import bcrypt from 'bcryptjs';
import { getMongoUri } from './env';

export interface IUser {
  _id: mongoose.Types.ObjectId;
  googleId?: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  bio: string;
  profileColor: string;
  emojiStatus: string;
  blogPinHash: string;
  safePinHash: string;
  blogPinEnc?: string | null;
  safePinEnc?: string | null;
  streakCount: number;
  lastActiveDate: Date | null;
  followers: mongoose.Types.ObjectId[];
  following: mongoose.Types.ObjectId[];
  isActive: boolean;
  fcmToken: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IDecoyBlog {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  title: string;
  content: string;
  mood: string;
  isPublic: boolean;
  isDraft: boolean;
  dailyPrompt?: {
    promptText?: string | null;
    isPromptResponse?: boolean;
  };
  readTimeMinutes: number;
  tags: string[];
  likes: mongoose.Types.ObjectId[];
  likesCount: number;
  commentsCount: number;
  bookmarks: mongoose.Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

export interface IPrivateChat {
  _id: mongoose.Types.ObjectId;
  participants: mongoose.Types.ObjectId[];
  lastMessage: mongoose.Types.ObjectId | null;
  lastMessageAt: Date;
  lastMessagePreview: string;
  lastMessageSender: mongoose.Types.ObjectId | null;
  unreadCounts: Map<string, number> | Record<string, number>;
  archivedBy: mongoose.Types.ObjectId[];
  mutedBy: mongoose.Types.ObjectId[];
  pinnedBy: mongoose.Types.ObjectId[];
  selfDestructTimer: number;
  folder: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IMessage {
  _id: mongoose.Types.ObjectId;
  chatId: mongoose.Types.ObjectId;
  senderId: mongoose.Types.ObjectId;
  text: string;
  imageUrl: string | null;
  fileUrl: string | null;
  fileName: string | null;
  fileSize: number | null;
  fileMimeType: string | null;
  isRead: boolean;
  readAt: Date | null;
  messageType: string;
  isEdited: boolean;
  editedAt: Date | null;
  voiceDuration: number;
  expiresAt: Date | null;
  timestamp: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IConsoleAuditLog {
  _id: mongoose.Types.ObjectId;
  action: string;
  targetType: string;
  targetId?: string;
  targetLabel?: string;
  details?: string;
  ip?: string;
  createdAt: Date;
}

export interface IConsoleServerNode {
  _id: mongoose.Types.ObjectId;
  name: string;
  url: string;
  environment: 'production' | 'staging' | 'local';
  notes?: string;
  createdAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    googleId: { type: String, sparse: true, unique: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    displayName: { type: String, trim: true, default: '' },
    avatarUrl: { type: String, default: '' },
    bio: { type: String, default: '' },
    profileColor: { type: String, trim: true, default: '' },
    emojiStatus: { type: String, trim: true, default: '' },
    blogPinHash: { type: String, required: true, select: false },
    safePinHash: { type: String, required: true, select: false },
    blogPinEnc: { type: String, default: null, select: false },
    safePinEnc: { type: String, default: null, select: false },
    streakCount: { type: Number, default: 0 },
    lastActiveDate: { type: Date, default: null },
    followers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    following: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    isActive: { type: Boolean, default: true },
    fcmToken: { type: String, default: null },
  },
  { timestamps: true }
);

const DecoyBlogSchema = new Schema<IDecoyBlog>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true },
    content: { type: String, required: true },
    mood: { type: String, default: 'Reflective' },
    isPublic: { type: Boolean, default: false },
    isDraft: { type: Boolean, default: false },
    dailyPrompt: {
      promptText: { type: String, default: null },
      isPromptResponse: { type: Boolean, default: false },
    },
    readTimeMinutes: { type: Number, default: 1 },
    tags: [{ type: String, trim: true }],
    likes: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    likesCount: { type: Number, default: 0 },
    commentsCount: { type: Number, default: 0 },
    bookmarks: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true }
);

const PrivateChatSchema = new Schema<IPrivateChat>(
  {
    participants: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
    lastMessage: { type: Schema.Types.ObjectId, ref: 'Message', default: null },
    lastMessageAt: { type: Date, default: Date.now },
    lastMessagePreview: { type: String, default: '' },
    lastMessageSender: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    unreadCounts: { type: Map, of: Number, default: {} },
    archivedBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    mutedBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    pinnedBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    selfDestructTimer: { type: Number, default: 0 },
    folder: { type: String, default: 'all' },
  },
  { timestamps: true }
);

const MessageSchema = new Schema<IMessage>(
  {
    chatId: { type: Schema.Types.ObjectId, ref: 'PrivateChat', required: true },
    senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, default: '' },
    imageUrl: { type: String, default: null },
    fileUrl: { type: String, default: null },
    fileName: { type: String, default: null },
    fileSize: { type: Number, default: null },
    fileMimeType: { type: String, default: null },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
    messageType: { type: String, default: 'text' },
    isEdited: { type: Boolean, default: false },
    editedAt: { type: Date, default: null },
    voiceDuration: { type: Number, default: 0 },
    expiresAt: { type: Date, default: null },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

const ConsoleAuditLogSchema = new Schema<IConsoleAuditLog>(
  {
    action: { type: String, required: true, index: true },
    targetType: { type: String, required: true },
    targetId: { type: String, default: '' },
    targetLabel: { type: String, default: '' },
    details: { type: String, default: '' },
    ip: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'console_audit_logs' }
);

const ConsoleServerNodeSchema = new Schema<IConsoleServerNode>(
  {
    name: { type: String, required: true, trim: true },
    url: { type: String, required: true, unique: true, trim: true },
    environment: {
      type: String,
      enum: ['production', 'staging', 'local'],
      default: 'production',
    },
    notes: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'console_server_nodes' }
);

type GlobalCache = {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
};

const g = globalThis as typeof globalThis & {
  __safeblogConsoleMongoose?: GlobalCache;
};

if (!g.__safeblogConsoleMongoose) {
  g.__safeblogConsoleMongoose = { conn: null, promise: null };
}

export async function connectDb(): Promise<typeof mongoose> {
  const cache = g.__safeblogConsoleMongoose!;
  if (cache.conn && mongoose.connection.readyState === 1) {
    return cache.conn;
  }

  const uri = getMongoUri();
  if (!uri) {
    throw new Error('MONGODB_URI is not configured in .env');
  }

  if (!cache.promise) {
    cache.promise = mongoose
      .connect(uri, {
        bufferCommands: false,
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 6000,
      })
      .then((m) => {
        cache.conn = m;
        return m;
      })
      .catch((err) => {
        cache.promise = null;
        cache.conn = null;
        throw err;
      });
  }

  return cache.promise;
}

export const User: Model<IUser> =
  (mongoose.models.User as Model<IUser>) || mongoose.model<IUser>('User', UserSchema);

export const DecoyBlog: Model<IDecoyBlog> =
  (mongoose.models.DecoyBlog as Model<IDecoyBlog>) ||
  mongoose.model<IDecoyBlog>('DecoyBlog', DecoyBlogSchema);

export const PrivateChat: Model<IPrivateChat> =
  (mongoose.models.PrivateChat as Model<IPrivateChat>) ||
  mongoose.model<IPrivateChat>('PrivateChat', PrivateChatSchema);

export const Message: Model<IMessage> =
  (mongoose.models.Message as Model<IMessage>) ||
  mongoose.model<IMessage>('Message', MessageSchema);

export const ConsoleAuditLog: Model<IConsoleAuditLog> =
  (mongoose.models.ConsoleAuditLog as Model<IConsoleAuditLog>) ||
  mongoose.model<IConsoleAuditLog>('ConsoleAuditLog', ConsoleAuditLogSchema);

export const ConsoleServerNode: Model<IConsoleServerNode> =
  (mongoose.models.ConsoleServerNode as Model<IConsoleServerNode>) ||
  mongoose.model<IConsoleServerNode>('ConsoleServerNode', ConsoleServerNodeSchema);

export async function hashPin(plainPin: string): Promise<string> {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(plainPin, salt);
}

export async function comparePin(plainPin: string, hash: string): Promise<boolean> {
  if (!hash) return false;
  return bcrypt.compare(plainPin, hash);
}

export async function recordAudit(entry: {
  action: string;
  targetType: string;
  targetId?: string;
  targetLabel?: string;
  details?: string;
  ip?: string;
}): Promise<void> {
  try {
    await connectDb();
    await ConsoleAuditLog.create(entry);
  } catch (err) {
    console.error('[ConsoleAudit] Failed to record audit log:', err);
  }
}
