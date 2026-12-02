"use client";

/** The coordinator's round profile picture, or its initial on an accent tile when none is set. */
export function CoordinatorAvatar({ name, avatar, size = 28 }: { name: string; avatar: string | null; size?: number }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.46) };
  if (avatar) {
    return <img className="coav coav-img" src={avatar} alt="" style={style} />;
  }
  return <span className="coav coav-tile" style={style} aria-hidden>{(name.trim()[0] ?? "?").toUpperCase()}</span>;
}
