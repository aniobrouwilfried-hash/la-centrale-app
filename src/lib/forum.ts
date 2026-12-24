export type Post = {
  id: string; author_id: string; parent_id: string | null; body: string; pinned: boolean; hidden: boolean; hidden_reason: string; created_at: string;
  profiles: { full_name: string; role: string } | null;
};

export function authorName(p: Post): string {
  const n = p.profiles?.full_name ?? "Membre";
  const staff = p.profiles && !["livreur", "vendeur"].includes(p.profiles.role);
  return staff ? `LA CENTRALE (publié par ${n})` : n;
}
