// Sweep the player's horizontal movement against a box padded for body clearance.
export function stopAtObstacle(start, target, bounds) {
  const dx = target.x - start.x;
  const dz = target.z - start.z;
  if (dx === 0 && dz === 0) return;

  const { min, max } = bounds;
  if (dx === 0 && (start.x <= min.x || start.x >= max.x)) return;
  if (dz === 0 && (start.z <= min.z || start.z >= max.z)) return;

  const xEntry = dx === 0 ? -Infinity : ((dx > 0 ? min.x : max.x) - start.x) / dx;
  const xExit = dx === 0 ? Infinity : ((dx > 0 ? max.x : min.x) - start.x) / dx;
  const zEntry = dz === 0 ? -Infinity : ((dz > 0 ? min.z : max.z) - start.z) / dz;
  const zExit = dz === 0 ? Infinity : ((dz > 0 ? max.z : min.z) - start.z) / dz;
  const entry = Math.max(xEntry, zEntry);
  const exit = Math.min(xExit, zExit);
  if (entry < 0 || entry > 1 || entry >= exit) return;

  const clearance = 0.001;
  if (xEntry >= zEntry) target.x = (dx > 0 ? min.x - clearance : max.x + clearance);
  else target.z = (dz > 0 ? min.z - clearance : max.z + clearance);
}
