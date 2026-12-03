// The one thing to do next, with a big Start button and a direct check-off.
import { Clock } from 'lucide-react'
import { fmtClock, fmtDue, fmtMin } from '../../engine/time'
import { Badge, Button, Card, CheckCircle, Stack, Text } from '../../ui'
import { pieceName } from '../items/pieces'
import type { Piece } from '../items/pieces'
import { usePieceActions } from '../items/usePieceActions'

export function NextUpCard({ piece, behind, onStart }: { piece: Piece; behind: boolean; onStart: (p: Piece) => void }) {
  const actions = usePieceActions()
  return (
    <Card tone="accent" padding="roomy" as="section" aria-label="Next up">
      <Stack gap={4}>
        <div className="next-top">
          <Stack gap={2} className="u-grow">
            <Text variant="small" strong>
              Next up
            </Text>
            <div className="next-badges">
              {piece.courseName ? <Badge course={piece.courseColor}>{piece.courseName}</Badge> : null}
            </div>
            <Text variant="title" as="h2">
              {piece.title}
            </Text>
            {piece.kind === 'chunk' && piece.chunkTitle && piece.chunkTitle !== piece.title ? <Text variant="lead">{piece.chunkTitle}</Text> : null}
            <Text numeric>
              {fmtMin(piece.minutes)}
              {piece.start && piece.end ? `, ${fmtClock(piece.start)} to ${fmtClock(piece.end)}` : ''}
            </Text>
            {piece.due ? (
              <Text variant="small" muted>
                {piece.late ? `LATE, was due ${fmtDue(piece.due)}` : `Finish by ${fmtDue(piece.due)}`}
              </Text>
            ) : null}
            {behind ? (
              <Text variant="small" strong className="next-behind">
                <Clock aria-hidden="true" /> Behind the clock
              </Text>
            ) : null}
          </Stack>
          <CheckCircle size="lg" checked={false} onChange={() => actions.checkOff(piece)} label={`Mark ${pieceName(piece)} done`} />
        </div>
        <Button size="lg" fullWidth onClick={() => onStart(piece)}>
          Start
        </Button>
      </Stack>
    </Card>
  )
}
