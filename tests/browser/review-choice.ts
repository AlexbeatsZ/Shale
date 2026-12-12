import type { Locator } from '@playwright/test';
import { expect } from './test';

export async function expectPeerChoices(scope: Locator, labels: [string, string], viewportWidth: number) {
  const choices = scope.locator('.review-choices');
  const buttons = choices.getByRole('button');
  await scope.page().mouse.move(0, 0);
  await expect(buttons).toHaveText(labels);
  for (const label of labels) await expect(choices.getByRole('button', { name: label, exact: true })).toBeEnabled();
  await expect(choices.locator('svg')).toHaveCount(0);

  const [leftChoice, rightChoice] = await buttons.evaluateAll(elements => elements.map(button => {
    const style = getComputedStyle(button);
    const { left, right, top, width, height } = button.getBoundingClientRect();
    return {
      left, right, top, width, height, controlHeight: Number.parseFloat(style.getPropertyValue('--ui-control-height')),
      text: [style.color, style.fontFamily, style.fontSize, style.lineHeight, style.fontWeight, style.padding],
      surface: {
        background: style.backgroundColor, image: style.backgroundImage, shadow: style.boxShadow,
        border: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
        outline: style.outlineStyle,
      },
    };
  }));
  expect(leftChoice.text).toEqual(rightChoice.text);
  expect(leftChoice.height).toBe(rightChoice.height);
  expect(leftChoice.top).toBe(rightChoice.top);
  expect(leftChoice.right).toBeLessThan(rightChoice.left);
  for (const choice of [leftChoice, rightChoice]) {
    expect(choice.surface).toEqual({
      background: 'rgba(0, 0, 0, 0)', image: 'none', shadow: 'none',
      border: ['0px', '0px', '0px', '0px'], outline: 'none',
    });
    expect(choice.width).toBeGreaterThanOrEqual(viewportWidth <= 768 ? 48 : 32);
    expect(choice.height).toBeGreaterThanOrEqual(viewportWidth <= 768 ? 48 : choice.controlHeight);
    expect(choice.left).toBeGreaterThanOrEqual(0);
    expect(choice.right).toBeLessThanOrEqual(viewportWidth);
  }
}

export async function clickChoiceGap(scope: Locator) {
  const [left, right] = await scope.locator('.review-choices').getByRole('button').evaluateAll(buttons =>
    buttons.map(button => button.getBoundingClientRect().toJSON()));
  await scope.page().mouse.click((left.right + right.left) / 2, left.top + left.height / 2);
}
