/** An animated GIF from a Legacy Post, hotlinked from Giphy as it was there. Decorative, so it has no alt text. */
export function Giphy({ id }: { id: string }) {
  return (
    <figure className="my-8">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`https://i.giphy.com/media/${id}/giphy.webp`} alt="" loading="lazy" className="mx-auto h-auto max-h-[420px] max-w-full rounded-lg" />
    </figure>
  )
}
