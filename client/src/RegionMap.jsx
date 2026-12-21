import {useLanguage} from "./Locale.jsx";
import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const tiles = import.meta.env?.VITE_MAP_TILES || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

function markerNode(people) {
  const icon = document.createElement("span");
  const person = people[0];
  if (people.length === 1 && /^\/api\/avatars\/[a-f0-9]{32}$/.test(person.avatarUrl)) {
    const avatar = document.createElement("img");
    avatar.alt = "";
    avatar.addEventListener("error",() => { icon.textContent = person.name.slice(0,2).toUpperCase(); },{once:true});
    avatar.src = person.avatarUrl;
    icon.append(avatar);
  } else icon.textContent = people.length > 1 ? String(people.length) : person.name.slice(0,2).toUpperCase();
  return icon;
}

function labelMarkers(markers, t) {
  for (const {element,rows} of markers) {
    const label = rows.length > 1 ? `${rows.length} ${t("perfis nesta região")}` : `${t("Perfil de")} ${rows[0].name} ${t("nesta região")}`;
    element.title = label;
    element.setAttribute("aria-label", label);
  }
}

export default function RegionMap({ region, people, onOpenProfile }) {
  const {t}=useLanguage();
  const holder = useRef(null);
  const mapRef = useRef(null);
  const tileRef = useRef(null);
  const openProfile = useRef(onOpenProfile);
  const markers = useRef([]);
  const translate = useRef(t);
  useEffect(() => { openProfile.current = onOpenProfile; },[onOpenProfile]);
  const [fault, setFault] = useState(false);
  const [group, setGroup] = useState([]);
  useEffect(() => {
    const map = L.map(holder.current, { scrollWheelZoom: false, zoomControl: false, minZoom: 2, maxZoom: 13 })
      .setView([region.latitude, region.longitude], 10);
    mapRef.current = map;
    setFault(false);
    const layer = L.tileLayer(tiles, {
      maxZoom: 13,
      referrerPolicy: "origin",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" rel="noreferrer">OpenStreetMap</a>',
    });
    tileRef.current = layer;
    layer.on("tileerror", () => setFault(true)).addTo(map);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => map.invalidateSize());
    observer?.observe(holder.current);
    return () => {
      observer?.disconnect();
      layer.off("tileerror");
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
    };
  },[region]);

  // A language change should not re-center the map or request tiles again.
  useEffect(() => {
    translate.current = t;
    labelMarkers(markers.current, t);
    const control = L.control.zoom({zoomInTitle:t("Aproximar mapa"),zoomOutTitle:t("Afastar mapa")}).addTo(mapRef.current);
    return () => control.remove();
  },[region,t]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = L.layerGroup().addTo(map);
    const locate = (point) => {
      const raw = point.longitude - region.longitude;
      return L.latLng(point.latitude, point.longitude + (raw > 180 ? -360 : raw < -180 ? 360 : 0));
    };
    const marked = people.filter(person => person.region);
    if (marked.length) map.fitBounds([locate(region), ...marked.map(item => locate(item.region))], { padding: [38,38], maxZoom: 10 });
    function draw() {
      const clusters = [];
      setGroup([]);
      markers.current = [];
      layer.clearLayers();
      for (const person of marked) {
        const latLng = locate(person.region);
        const pixel = map.project(latLng);
        const existing = clusters.find(cluster => cluster.pixel.distanceTo(pixel) < 46);
        if (existing) existing.people.push(person);
        else clusters.push({ pixel, latLng, people: [person] });
      }
      for (const cluster of clusters) {
        const rows = cluster.people;
        const icon = L.divIcon({ className: "region-marker", html: markerNode(rows), iconSize: [40,40] });
        const marker = L.marker(cluster.latLng, { icon });
        marker.on("click", () => rows.length > 1 ? setGroup(rows) : openProfile.current?.(rows[0]));
        marker.addTo(layer);
        markers.current.push({element:marker.getElement(),rows});
      }
      labelMarkers(markers.current, translate.current);
    }
    map.on("zoomend", draw);
    draw();
    return () => {
      map.off("zoomend", draw);
      markers.current = [];
      layer.remove();
    };
  }, [region, people]);

  return <>
    <div className="region-map" ref={holder} role="region" aria-label={t("Mapa de áreas aproximadas")} />
    <button className="secondary" onClick={() => mapRef.current?.setView([region.latitude,region.longitude],10)}>
      {t("Voltar ao centro da região")}
    </button>
    {fault && <div>
      <p role="status">{t("Algumas partes do mapa não carregaram. A lista continua disponível.")}</p>
      <button className="secondary" onClick={() => { setFault(false); tileRef.current?.redraw(); }}>
        {t("Tentar carregar o mapa novamente")}
      </button>
    </div>}
    {group.length > 0 && <section className="region-group">
      <h3>{t("Na mesma região")}</h3>
      {group.map(person => <button key={person.id} className="secondary" onClick={() => onOpenProfile?.(person)}>@{person.username}</button>)}
      <button className="secondary" onClick={() => setGroup([])}>{t("Fechar grupo")}</button>
    </section>}
    <small>{t("Somente participantes que autorizaram marcadores aparecem no mapa. A posição representa a região inteira.")}</small>
  </>;
}
