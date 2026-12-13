/**
 * سجل محادثات سند: كل مستخدم يشوف محادثاته هو بس (orgs/{org}/aiChats، والقاعدة تقصرها على صاحبها).
 * نحتفظ بآخر MAX_CHATS محادثة، والأقدم تنمسح تلقائياً.
 * سند وهو يرد يقرأ المحادثة الحالية بس — السجل للرجوع له، مو يدخل في كل سؤال.
 */
import { auth } from './firebase';
import { getWhere, setOne, deleteOne, where, getActiveOrgId } from './firestoreService';
import type { ChatTurn } from './assistantClient';

export const MAX_CHATS = 20;
const MAX_TURNS = 40;
const MAX_TEXT = 4000;

export interface AiChat {
  id: string;
  userId: string;
  title: string;
  turns: ChatTurn[];
  at: number; // آخر تحديث (ms)
}

function ctx(): { org: string; uid: string } | null {
  const uid = auth?.currentUser?.uid;
  let org = '';
  try { org = getActiveOrgId(); } catch { /* ما فيه مؤسسة */ }
  return uid && org ? { org, uid } : null;
}

export function newChatId(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export async function listMyChats(): Promise<AiChat[]> {
  const c = ctx();
  if (!c) return [];
  const rows = await getWhere(c.org, 'aiChats', [where('userId', '==', c.uid)]);
  const chats = rows
    .map(r => ({ id: String(r.id), userId: String(r.userId), title: String(r.title ?? ''), turns: Array.isArray(r.turns) ? r.turns : [], at: Number(r.at) || 0 }))
    .sort((a, b) => b.at - a.at);
  // تنظيف: نخلي آخر MAX_CHATS بس
  const extra = chats.slice(MAX_CHATS);
  extra.forEach(x => { deleteOne(c.org, 'aiChats', x.id).catch(() => {}); });
  return chats.slice(0, MAX_CHATS);
}

export async function saveChat(id: string, turns: ChatTurn[]): Promise<AiChat | null> {
  const c = ctx();
  if (!c || turns.length === 0) return null;
  const firstQ = turns.find(t => t.role === 'user')?.text ?? '';
  const chat: AiChat = {
    id,
    userId: c.uid,
    title: firstQ.replace(/\s+/g, ' ').trim().slice(0, 70) || 'محادثة',
    turns: turns.slice(-MAX_TURNS).map(t => ({ role: t.role, text: String(t.text ?? '').slice(0, MAX_TEXT) })),
    at: Date.now(),
  };
  await setOne(c.org, 'aiChats', id, chat);
  return chat;
}

export async function deleteChat(id: string): Promise<void> {
  const c = ctx();
  if (!c) return;
  await deleteOne(c.org, 'aiChats', id);
}

/** "اليوم 3:05 م" / "أمس" / "12 ديسمبر" */
export function chatWhen(at: number, now = Date.now()): string {
  if (!at) return '';
  const d = new Date(at), n = new Date(now);
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const y = new Date(n); y.setDate(n.getDate() - 1);
  if (sameDay(d, n)) {
    const h = d.getHours(), m = String(d.getMinutes()).padStart(2, '0');
    return `اليوم ${h % 12 || 12}:${m} ${h < 12 ? 'ص' : 'م'}`;
  }
  if (sameDay(d, y)) return 'أمس';
  const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  return `${d.getDate()} ${months[d.getMonth()]}${d.getFullYear() !== n.getFullYear() ? ' ' + d.getFullYear() : ''}`;
}
