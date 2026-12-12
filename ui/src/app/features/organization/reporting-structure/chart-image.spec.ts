import { BOX_H, BOX_W, layoutChart, splitChildren } from './chart-image';
import { TreeNode } from './reporting-trees';

const node = (key: string, children: TreeNode[] = []): TreeNode => ({
  key,
  kind: children.length ? 'department' : 'person',
  label: key,
  meta: '',
  code: '',
  employee: null,
  children,
  people: children.length,
});

describe('reporting structure image', () => {
  it('stacks more than two people without reports in one column', () => {
    const a = node('a', [node('a1')]);
    expect(splitChildren([a, node('x'), node('y')]).column).toEqual([]);
    expect(splitChildren([a, node('x'), node('y'), node('z')]).column.map((n) => n.key)).toEqual([
      'x',
      'y',
      'z',
    ]);
  });

  it('places the children under their parent and only the open ones', () => {
    const root = node('root', [node('b', [node('b1')]), node('c', [node('c1')])]);
    const open = layoutChart([root], () => true);
    expect(open.boxes.map((b) => b.node.key)).toEqual(['root', 'b', 'b1', 'c', 'c1']);
    const [r, b, , c] = open.boxes;
    expect(r.x + BOX_W / 2).toBe((b.x + c.x) / 2 + BOX_W / 2); // centred over its children
    expect(b.y).toBeGreaterThan(r.y + BOX_H);
    expect(open.width).toBeGreaterThanOrEqual(2 * BOX_W);

    const closed = layoutChart([root], (n) => n.key !== 'root');
    expect(closed.boxes.map((x) => x.node.key)).toEqual(['root']);
    expect(closed.lines).toEqual([]);
  });
});
