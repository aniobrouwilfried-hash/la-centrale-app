"use client";
import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Zone = { id: number; name: string; base_fee: number; active: boolean };

export function useZones(): Zone[] {
  const [zones, setZones] = useState<Zone[]>([]);
  useEffect(() => {
    supabase().from("zones").select("*").eq("active", true).order("name").then(({ data }) => setZones((data as Zone[]) ?? []));
  }, []);
  return zones;
}
