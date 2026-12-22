export default function AnswerCard({ data }) {
  return (
    <div className="answer-container">
      <h2 className="answer-label">{data.noMatch ? "No matching FAQ" : "Published FAQ answer"}</h2>
      <p className="answer-text">{data.answer}</p>
    </div>
  );
}
