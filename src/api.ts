
export async function askAI(action: string, payload: unknown) {
  try {
    const res = await fetch('/api/ai', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('sn-token') || ''}`
      },
      body: JSON.stringify({ action, payload })
    });

    const data = await res.json();

    if (!res.ok) {
      console.error('AI backend error:', data);
      return {
        demo: true,
        answer: `Gemini API error: ${data.error || res.statusText}`
      };
    }

    return data;

  } catch (error) {
    console.error('AI connection error:', error);

    return {
      demo: true,
      answer: 'Could not connect to the AI server. Check that the backend is running.'
    };
  }
}
