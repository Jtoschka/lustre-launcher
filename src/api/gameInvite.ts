import api from './index';

/** Пригласить друга в игру каталога: сообщение-приглашение в личный чат (см. backend controllers/game_invite.go) */
export async function sendGameInvite(friendId: number, gameId: number): Promise<{ conversation_id: number }> {
  const res = await api.post(`/chat/game-invite/${friendId}`, { game_id: gameId });
  return res.data;
}
