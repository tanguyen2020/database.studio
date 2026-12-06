<script lang="ts">
  // Lives INSIDE <SvelteFlow> (the flow helpers only work there) and hands the
  // diagram its viewport actions: open at a readable zoom, and "Fit" everything.
  import { useNodesInitialized, useSvelteFlow } from '@xyflow/svelte'
  import { readableViewport } from '$lib/er/diagram'

  interface Props {
    /** the canvas element (its size is the pane the diagram is fitted into) */
    pane: () => HTMLElement | null
    /** bumped by the diagram after a (re)layout → open it at a readable zoom again */
    fitTick: number
    register: (api: { fitAll: () => void; fitReadable: () => void }) => void
  }
  let { pane, fitTick, register }: Props = $props()
  const flow = useSvelteFlow()
  const ready = useNodesInitialized()

  function fitReadable(duration = 0) {
    const nodes = flow.getNodes()
    const el = pane()
    if (!nodes.length || !el) return
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return
    void flow.setViewport(readableViewport(flow.getNodesBounds(nodes), { width: r.width, height: r.height }), { duration })
  }
  function fitAll() {
    void flow.fitView({ padding: 0.06, maxZoom: 1, duration: 250 })
  }
  $effect(() => register({ fitAll, fitReadable: () => fitReadable(250) }))

  let seen = -1
  $effect(() => {
    const tick = fitTick
    if (!ready.current || tick === seen) return
    seen = tick
    requestAnimationFrame(() => fitReadable())
  })
</script>
