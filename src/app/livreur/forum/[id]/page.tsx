import { redirect } from "next/navigation";
export default async function OldTopic({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/livreur/communaute/${id}`);
}
