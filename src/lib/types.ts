import type { OrderStatus, LivreurStatus } from "./labels";

export type Order = {
  id: string; ref: string; vendeur_id: string; livreur_id: string | null; status: OrderStatus;
  recipient_name: string; recipient_phone: string; address: string; landmark: string;
  lat: number | null; lng: number | null; zone: string; content: string; declared_value: number;
  delivery_fee: number; livreur_amount: number; platform_amount: number;
  payment_mode: "prepaye" | "a_la_livraison"; amount_to_collect: number; slot: string; instructions: string;
  attempts: number; created_at: string; confirmed_at: string | null; assigned_at: string | null;
  collected_at: string | null; delivered_at: string | null; closed_at: string | null; updated_at: string;
};

export type Livreur = {
  id: string; badge_code: string; status: LivreurStatus; vehicle_type: string; plate: string; zone: string;
  categories: string[]; emergency_contact: string; photo_path: string | null; id_doc_path: string | null;
  id_back_path: string | null; license_path: string | null; commune: string; quartier: string; home_status: import("./labels").HomeStatus;
  decision_note: string; verified_at: string | null; available: boolean; capacity: number; created_at: string;
};

export type Vendeur = {
  id: string; business_name: string; pickup_address: string; pickup_landmark: string; zone: string; validated: boolean; created_at: string;
};

export type Payment = {
  id: string; order_id: string; livreur_id: string | null; method: string; amount: number; reference: string;
  status: "declare" | "reverse" | "ecart" | "valide"; declared_at: string; remit_reference: string; remitted_at: string | null; note: string;
};

export type Ticket = {
  id: string; order_id: string | null; opened_by: string | null; opened_by_label: string; priority: "P1" | "P2" | "P3" | "P4";
  category: string; description: string; status: "ouvert" | "en_cours" | "resolu"; resolution: string; created_at: string; resolved_at: string | null;
};
