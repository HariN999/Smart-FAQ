const API = "http://127.0.0.1:8000";

export async function adminLogin(username, password) {
  const res = await fetch(`${API}/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });

  if (!res.ok) throw new Error("Login failed");
  return res.json();
}

export async function getProtected(token) {
  const res = await fetch(`${API}/admin/protected`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  return res.json();
}
export async function fetchFaqs(token) {
  const res = await fetch(`${API}/admin/faqs`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  return res.json();
}

export async function addFaq(token, faq) {
  const res = await fetch(`${API}/admin/faqs`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(faq),
  });
  return res.json();
}

export async function updateFaq(token, id, faq) {
  const response = await fetch(`${API}/admin/faqs/${id}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(faq),
  });
  if (!response.ok) throw new Error("Could not save the FAQ.");
}

export async function setFaqPublication(token, id, published) {
  const response = await fetch(`${API}/admin/faqs/${id}/publication`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ published }),
  });
  if (!response.ok) throw new Error("Could not update FAQ publication.");
}

export async function deleteFaq(token, id) {
  await fetch(`${API}/admin/faqs/${id}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}
