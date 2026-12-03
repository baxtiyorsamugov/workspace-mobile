export function finishesBackSwipe(translationX: number, translationY: number, velocityX: number) {
  return translationX > Math.abs(translationY) * 2 &&
    (translationX >= 64 || (translationX >= 32 && velocityX >= 500));
}
