import { Button } from "@/components/ui/button";

export type RoomButton = { id: string; name: string; icon: string };

/** The room buttons above an office picture: "Whole office" plus one per room. `value` null is the whole office. */
export function RoomButtons({ rooms, value, onChange, label = "Rooms", className = "" }: {
  rooms: readonly RoomButton[]; value: string | null; onChange: (id: string | null) => void; label?: string; className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`flex flex-wrap gap-1.5 ${className}`}>
      <Button type="button" size="sm" variant={value === null ? "default" : "outline"} aria-pressed={value === null} onClick={() => onChange(null)}>Whole office</Button>
      {rooms.map((r) => (
        <Button key={r.id} type="button" size="sm" variant={value === r.id ? "default" : "outline"} aria-pressed={value === r.id} onClick={() => onChange(r.id)}>
          <span aria-hidden="true">{r.icon}</span> {r.name}
        </Button>
      ))}
    </div>
  );
}
