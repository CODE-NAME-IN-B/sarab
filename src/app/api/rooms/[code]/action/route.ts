import { NextResponse } from 'next/server';
import { submitRoomAction } from '@/lib/roomStore';
import type { GameAction } from '@/engine/types';

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await context.params;
    const body = (await req.json()) as { playerId?: string; action?: GameAction };
    if (!body.playerId || !body.action) {
      return NextResponse.json({ ok: false, error: 'بيانات الإجراء ناقصة' }, { status: 400 });
    }
    const res = submitRoomAction(code, body.playerId, body.action);
    if (!res.ok) return NextResponse.json(res, { status: 400 });
    return NextResponse.json(res);
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذّر تنفيذ الإجراء' }, { status: 400 });
  }
}
