import { NextResponse } from 'next/server';
import { addBotsToRoom, joinRoom, startRoomGame } from '@/lib/roomStore';

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await context.params;
    const body = (await req.json()) as {
      intent?: 'join' | 'add_bots' | 'start';
      name?: string;
      playerId?: string;
      targetTotal?: number;
      fillBots?: boolean;
    };

    if (body.intent === 'add_bots') {
      const res = addBotsToRoom(code, body.playerId ?? '', body.targetTotal ?? 4);
      if (res.error) return NextResponse.json(res, { status: 400 });
      return NextResponse.json(res);
    }

    if (body.intent === 'start') {
      const res = startRoomGame(code, body.playerId ?? '', body.fillBots !== false);
      if (res.error) return NextResponse.json(res, { status: 400 });
      return NextResponse.json(res);
    }

    const res = joinRoom(code, body.name ?? 'مسافر');
    if ('error' in res) return NextResponse.json(res, { status: 400 });
    return NextResponse.json(res);
  } catch {
    return NextResponse.json({ error: 'طلب غير صالح' }, { status: 400 });
  }
}
