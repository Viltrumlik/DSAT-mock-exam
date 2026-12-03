"use client";

import { useOfficeOptions } from "./officeApi";

/**
 * The group form's "Xona" suggestions (Sozlamalar › Xonalar): the live rooms' names as a `<datalist>` for the field's
 * `list`. The field stays free text — a group may meet somewhere not on the list yet.
 */
export function RoomOptions({ id }: { id: string }) {
  const options = useOfficeOptions();
  return (
    <datalist id={id}>
      {(options.data?.rooms ?? []).map((room) => (
        <option key={room.id} value={room.name}>
          {room.capacity !== null ? `${room.name}-xona, ${room.capacity} o'rin` : `${room.name}-xona`}
        </option>
      ))}
    </datalist>
  );
}
