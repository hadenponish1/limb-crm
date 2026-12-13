import { useEffect, useRef, useState } from 'react'
import { MapContainer, TileLayer, Marker, useMap } from 'react-leaflet'
import L from 'leaflet'
import { hasGoogleMaps, loadGoogleMaps } from '../lib/googleMaps'

// Close-up of one property: satellite on Google Maps, street map on the free fallback.
// With `moving` on, the pin can be dragged onto the right house; onMove({ lat, lng }) saves it.
export default function PropertyMap({ lat, lng, moving, onMove }) {
  const [google, setGoogle] = useState(hasGoogleMaps())
  const move = useRef(onMove)
  move.current = onMove
  return google
    ? <GoogleProperty lat={lat} lng={lng} moving={moving} move={move} onFail={() => setGoogle(false)} />
    : <StreetProperty lat={lat} lng={lng} moving={moving} move={move} />
}

function GoogleProperty({ lat, lng, moving, move, onFail }) {
  const div = useRef(null)
  const map = useRef(null)
  const pin = useRef(null)
  useEffect(() => {
    let live = true
    loadGoogleMaps().then((maps) => {
      if (!live || !div.current) return
      const at = { lat, lng }
      if (!map.current) {
        map.current = new maps.Map(div.current, { center: at, zoom: 19, mapTypeId: 'hybrid', tilt: 0, streetViewControl: true, fullscreenControl: true, mapTypeControl: true, mapTypeControlOptions: { mapTypeIds: ['hybrid', 'roadmap'] } })
        pin.current = new maps.Marker({ position: at, map: map.current })
        pin.current.addListener('dragend', (e) => move.current({ lat: e.latLng.lat(), lng: e.latLng.lng() }))
      }
      pin.current.setPosition(at)
      pin.current.setDraggable(!!moving)
      if (!moving) map.current.panTo(at)
    }).catch(() => live && onFail())
    return () => { live = false }
  }, [lat, lng, moving])
  return <div ref={div} className="pmap" />
}

const icon = L.divIcon({ className: 'pmap-pin', iconSize: [20, 20], iconAnchor: [10, 10] })

function Follow({ lat, lng, moving }) {
  const map = useMap()
  useEffect(() => { if (!moving) map.setView([lat, lng]) }, [lat, lng, moving, map])
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize())
    ro.observe(map.getContainer())
    return () => ro.disconnect()
  }, [map])
  return null
}

function StreetProperty({ lat, lng, moving, move }) {
  return (
    <MapContainer center={[lat, lng]} zoom={16} scrollWheelZoom={false} className="pmap">
      <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} />
      <Follow lat={lat} lng={lng} moving={moving} />
      <Marker key={moving ? 'move' : 'still'} position={[lat, lng]} icon={icon} draggable={!!moving}
        eventHandlers={{ dragend: (e) => { const p = e.target.getLatLng(); move.current({ lat: p.lat, lng: p.lng }) } }} />
    </MapContainer>
  )
}
