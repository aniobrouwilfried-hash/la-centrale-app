"use client";
import "leaflet/dist/leaflet.css";
import { MapContainer, TileLayer, CircleMarker, useMapEvents, useMap } from "react-leaflet";
import { useEffect } from "react";

const ABIDJAN: [number, number] = [5.3599, -3.9866];

function ClickHandler({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

function Recenter({ pos }: { pos: [number, number] | null }) {
  const map = useMap();
  useEffect(() => { if (pos) map.setView(pos, Math.max(map.getZoom(), 16)); }, [pos, map]);
  return null;
}

/** Carte OpenStreetMap : le client touche la carte pour placer son point de livraison. */
export default function MapPicker({ lat, lng, onPick }: { lat: number | null; lng: number | null; onPick: (lat: number, lng: number) => void }) {
  const pos: [number, number] | null = lat != null && lng != null ? [lat, lng] : null;
  return (
    <MapContainer center={pos ?? ABIDJAN} zoom={pos ? 16 : 12} className="h-64 w-full rounded-xl" scrollWheelZoom={false}>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <ClickHandler onPick={onPick} />
      <Recenter pos={pos} />
      {pos && <CircleMarker center={pos} radius={12} pathOptions={{ color: "#f28c28", fillColor: "#f28c28", fillOpacity: 0.6, weight: 3 }} />}
    </MapContainer>
  );
}
