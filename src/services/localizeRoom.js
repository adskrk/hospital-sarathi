/** "Room 205" / "Counter 3" shown in the user's language (data keeps the English text). */
export function localizeRoomOrCounter(roomOrCounter = '', language = 'en') {
  if (!roomOrCounter) return '';
  if (language === 'te') {
    return roomOrCounter.replace(/^Room\s+/i, 'గది ').replace(/^Counter\s+/i, 'కౌంటర్ ');
  }
  if (language === 'hi') {
    return roomOrCounter.replace(/^Room\s+/i, 'कमरा ').replace(/^Counter\s+/i, 'काउंटर ');
  }
  return roomOrCounter;
}
