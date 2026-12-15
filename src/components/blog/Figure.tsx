import Image from 'next/image'

// MDX passes attributes as strings (JS expressions are blocked in post content)
interface FigureProps {
  src: string
  width: number | string
  height: number | string
  alt: string
  caption?: string
  /** Where the image linked to on the Legacy Site, when that was more than its own file. */
  href?: string
}

export function Figure({ src, width, height, alt, caption, href }: FigureProps) {
  const image = (
      <Image
        src={src}
        width={Number(width)}
        height={Number(height)}
        alt={alt}
        sizes="(min-width: 768px) 720px, 100vw"
        className="mx-auto h-auto max-w-full rounded-lg border border-uqa-gray-light"
      />
  )
  return (
    <figure className="my-8">
      {href ? <a href={href}>{image}</a> : image}
      {caption && <figcaption className="mt-3 text-center text-sm text-uqa-gray-mid">{caption}</figcaption>}
    </figure>
  )
}
