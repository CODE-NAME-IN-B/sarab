import { NextResponse } from 'next/server';
import { relaySignal, type RoomSignalMessage } from '@/lib/roomStore';

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await context.params;
    const body = (await req.json()) as RoomSignalMessage;
    if (!body.fromId || !body.kind) {
      return NextResponse.json({ ok: false, error: 'إشارة غير صالحة' }, { status: 400 });
    }
    const res = relaySignal(code, body);
    return NextResponse.json(res, { status: res.ok ? 200 : 404 });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذّر تمرير الإشارة' }, { status: 400 });
  }
}
