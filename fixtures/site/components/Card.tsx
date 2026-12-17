type Props = { src: string; onOpen: () => void };

export function Card({ src, onOpen }: Props) {
    return (
        <div onClick={onOpen}>
            <img src={src} />
            <input autoComplete="nope" />
            <a href="/more">More</a>
        </div>
    );
}