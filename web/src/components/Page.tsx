import type { ReactNode } from 'react'

/** Plain reading page: title plus one column. */
interface PageProps {
  title: string
  photo?: { file: string; alt: string }
  children: ReactNode
}

export function Page({ title, photo, children }: PageProps) {
  return (
    <>
      {photo && (
        <img
          src={`${import.meta.env.BASE_URL}photos/${photo.file}`}
          alt={photo.alt}
          width={1800}
          height={690}
          className="h-[30dvh] min-h-44 w-full object-cover"
        />
      )}
      <div className="mx-auto w-full max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
        <title>{`${title} | OverClock`}</title>
        <h1 className="text-5xl sm:text-6xl">{title}</h1>
        <div className="mt-6">{children}</div>
      </div>
    </>
  )
}

/** Scene fills the screen; text keeps to one narrow column, left or (on phones) below. */
export function SceneLayout({ scene, children }: { scene: ReactNode; children: ReactNode }) {
  return (
    <div className="grid flex-1 lg:grid-cols-[minmax(24rem,29rem)_1fr]">
      <div className="h-[44dvh] lg:sticky lg:top-0 lg:order-2 lg:h-[calc(100dvh-4.25rem)]">
        {scene}
      </div>
      <div className="flex flex-col justify-center px-5 py-6 sm:px-8 lg:py-8 lg:pl-12">
        {children}
      </div>
    </div>
  )
}
