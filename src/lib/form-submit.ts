import { startTransition, type FormEvent } from "react";

/**
 * React vacía los campos no controlados al terminar un `<form action>`, incluso
 * cuando la acción devuelve un error. Enviar desde `onSubmit` evita ese reinicio
 * y conserva lo capturado. `useFormStatus` sigue funcionando si el formulario
 * mantiene también su prop `action`, que cubre el envío antes de hidratar.
 */
export function submitPreservingValues(action: (formData: FormData) => void) {
	return (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const { submitter } = event.nativeEvent as SubmitEvent;
		const formData = new FormData(event.currentTarget, submitter);
		startTransition(() => action(formData));
	};
}
