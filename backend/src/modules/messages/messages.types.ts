export type MessageSenderRole = 'customer' | 'worker' | 'owner';

export interface MessageRow {
  id: string;
  order_id: string;
  sender_id: string;
  sender_role: MessageSenderRole;
  body: string;
  created_at: string;
}

/** Satu pesan seperti yang dikirim ke Flutter; `mine` dihitung per pemanggil. */
export interface MessageView {
  id: string;
  order_id: string;
  sender_id: string;
  sender_role: MessageSenderRole;
  body: string;
  created_at: string;
  mine: boolean;
}

export interface ThreadView {
  items: MessageView[];
  /** Pesan dari lawan bicara yang belum dibaca pemanggil. */
  unread: number;
  /**
   * true bila order sudah selesai/dibatalkan. Riwayat tetap bisa dibaca,
   * tetapi pengiriman pesan baru ditolak backend (`403 chat_closed`).
   */
  closed: boolean;
}
