import { useRef, useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'
export function Dialog({
  title,
  children,
  close,
  wide = false,
  locked = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
  locked?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) close()
      }}
      onClick={(e) => {
        if (e.target === ref.current && !locked) close()
      }}
    >
      <div>
        <div className="modalhead">
          <h2>{title}</h2>
          <button disabled={locked} aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        <section className="body">{children}</section>
      </div>
    </dialog>
  )
}
